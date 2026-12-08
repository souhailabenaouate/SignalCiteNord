"""Assistant SignalCité : 3 rôles (citizen / technician / admin).
Mode LLM (API Claude + outils) si ANTHROPIC_API_KEY est définie, sinon mode « règles » (secours de démo).
Les chiffres viennent TOUJOURS de la base via les outils, jamais du modèle."""
import json
import os
import re
from typing import Literal, Optional

from pydantic import BaseModel

from . import services as svc
from .geo import find_commune_in_text

MODEL = os.getenv("CHAT_MODEL", "claude-sonnet-5-5")
TYPES = ["dechets", "voirie", "eclairage", "eau", "littoral", "autre"]


class ChatIn(BaseModel):
    message: str
    role: Literal["citizen", "technician", "admin"] = "citizen"
    session_id: Optional[str] = None       # identifiant de session (haché avant stockage)
    technician_id: Optional[str] = None
    lat: Optional[float] = None            # position partagée par l'utilisateur
    lon: Optional[float] = None
    history: list[dict] = []               # [{"role":"user|assistant","content":"..."}]


# ---------------------------------------------------------------- outils
def t_status(db, a, ctx):
    r = svc.get_by_code(db, a.get("tracking_code"))
    return svc.report_dict(r) if r else {"error": "not_found"}


def t_set_status(db, a, ctx):
    if a.get("status") not in svc.STATUSES:
        return {"error": "invalid_status", "allowed": svc.STATUSES}
    r = svc.set_status(db, a.get("tracking_code"), a["status"], ctx.get("technician"))
    return svc.report_dict(r) if r else {"error": "not_found"}


def t_create(db, a, ctx):
    lat, lon = ctx.get("lat"), ctx.get("lon")
    if lat is None or lon is None:
        lat, lon = a.get("lat"), a.get("lon")
    if lat is None or lon is None:
        hit = find_commune_in_text(a.get("place") or "")
        if hit:
            lat, lon = hit[0], hit[1]
    if lat is None or lon is None:
        return {"error": "need_location", "hint": "Demander la commune/quartier ou une position partagée."}
    if a.get("type") not in TYPES:
        return {"error": "invalid_type", "allowed": TYPES}
    urgency = max(1, min(5, int(a.get("urgency", 3))))
    r = svc.make_report(db, type=a["type"], urgency=urgency, lat=lat, lon=lon, text=a.get("text"),
                        id_anon=svc.anonymize(ctx.get("session") or "anonyme"))
    ctx["created"] = r.tracking_code
    return {"tracking_code": r.tracking_code, "status": r.status, "commune": r.commune}


TOOLS = {
    "get_report_status": (t_status, {"citizen", "technician", "admin"},
        "Statut d'un signalement à partir de son code de suivi (ex. SCN-0142).",
        {"tracking_code": {"type": "string"}}, ["tracking_code"]),
    "create_report": (t_create, {"citizen"},
        "Crée un signalement. Appeler seulement quand le type est clair. Lieu : 'place' (commune/quartier cité) si aucune position n'est partagée.",
        {"type": {"type": "string", "enum": TYPES}, "urgency": {"type": "integer", "minimum": 1, "maximum": 5},
         "text": {"type": "string"}, "place": {"type": "string"}}, ["type", "urgency"]),
    "next_task": (lambda db, a, ctx: svc.next_task(db, ctx.get("technician"), ctx.get("lat"), ctx.get("lon")),
        {"technician"}, "Prochaine tâche du technicien (urgence puis distance) avec lien d'itinéraire.", {}, []),
    "set_report_status": (t_set_status, {"technician"},
        "Change le statut : ouvert, en_cours ou resolu.",
        {"tracking_code": {"type": "string"}, "status": {"type": "string", "enum": list(svc.STATUSES)}},
        ["tracking_code", "status"]),
    "silent_communes": (lambda db, a, ctx: svc.silent_communes(db, a.get("threshold", 0.3)), {"admin"},
        "Communes silencieuses (IVT faible = peu de signalements par rapport aux attendus).",
        {"threshold": {"type": "number"}}, []),
    "overdue_critical": (lambda db, a, ctx: svc.overdue_critical(db), {"admin"},
        "Alertes critiques (urgence >= 4) non résolues au-delà du délai (SLA).", {}, []),
    "week_summary": (lambda db, a, ctx: svc.week_summary(db), {"admin"},
        "Résumé chiffré des 7 derniers jours.", {}, []),
}


def tool_schemas(role):
    return [{"name": n, "description": d, "input_schema": {"type": "object", "properties": p, "required": req}}
            for n, (_, roles, d, p, req) in TOOLS.items() if role in roles]


def call_tool(db, name, args, ctx):
    if name not in TOOLS or ctx["role"] not in TOOLS[name][1]:
        return {"error": "tool_not_allowed"}
    try:
        return TOOLS[name][0](db, args or {}, ctx)
    except Exception as e:  # ne jamais planter le chat
        return {"error": str(e)}


# ---------------------------------------------------------------- mode LLM
BASE = ("Tu es l'Assistant SignalCité, assistant du service de signalement citoyen du corridor Tanger–Assilah–M'diq–Fnideq–Tétouan. "
        "Réponds dans la langue de l'utilisateur (français, anglais, arabe ou darija), de façon courte et claire. "
        "N'invente jamais un chiffre ni un statut : utilise les outils. Si un outil échoue ou ne trouve rien, dis-le honnêtement. ")
SYSTEM = {
    "citizen": BASE + "Rôle : citoyen. Aide à signaler un problème : déduis le type "
               "(dechets, voirie, eclairage, eau, littoral), le lieu et l'urgence (1 à 5 ; 4-5 si danger). "
               "S'il manque le lieu, demande la commune/quartier ou la position ; propose aussi une photo. "
               "Une fois le signalement créé, donne le code de suivi. Réponds aussi aux questions simples : après un signalement il est "
               "classé, regroupé avec les doublons puis transmis à un technicien ; les délais dépendent de l'urgence.",
    "technician": BASE + "Rôle : technicien de terrain. Donne la prochaine tâche, l'itinéraire (lien) et change les statuts sur demande.",
    "admin": BASE + "Rôle : administrateur. Réponds aux questions sur les données uniquement à partir des outils.",
}


def get_client():
    import anthropic
    return anthropic.Anthropic()


def run_llm(db, body, ctx):
    client = get_client()
    messages = [m for m in body.history if m.get("role") in ("user", "assistant")][-10:]
    while messages and messages[0]["role"] != "user":
        messages.pop(0)  # l'API exige que le premier message soit celui de l'utilisateur
    messages.append({"role": "user", "content": body.message})
    tools = tool_schemas(body.role)
    for _ in range(6):
        resp = client.messages.create(model=MODEL, max_tokens=700, system=SYSTEM[body.role], tools=tools, messages=messages)
        if resp.stop_reason != "tool_use":
            return "".join(b.text for b in resp.content if b.type == "text").strip()
        messages.append({"role": "assistant", "content": resp.content})
        results = [{"type": "tool_result", "tool_use_id": b.id,
                    "content": json.dumps(call_tool(db, b.name, b.input, ctx), default=str, ensure_ascii=False)}
                   for b in resp.content if b.type == "tool_use"]
        messages.append({"role": "user", "content": results})
    return "Désolé, je n'ai pas pu terminer. Réessayez."


# ---------------------------------------------------------------- mode règles (secours)
CODE = re.compile(r"SCN-?\d{1,6}", re.I)
KW = {
    "voirie": r"\btrous?\b|\bnids?\b|route|chauss|trottoir|\bhole|\broad\b|pothole|pavement|حفرة|طريق",
    "dechets": r"poubelle|d[ée]chet|ordure|garbage|trash|waste|rubbish|زبل|نفايات",
    "eclairage": r"lampadaire|[ée]clairage|lumi[èe]re|light|lamp|إنارة|ضوء",
    "eau": r"fuite|\beau\b|water|leak|pipe|ماء|تسرب",
    "littoral": r"plage|\bmer\b|littoral|beach|\bsea\b|coast|شاطئ|بحر",
}
DANGER = r"danger|urgent|grave|accident|[ée]cole|school|enfant|child|câble|cable|inond|flood|خطر"


def lang(msg):
    if re.search(r"[\u0600-\u06FF]", msg):
        return "ar"
    return "en" if re.search(r"\b(the|is|where|what|my|please|hole|next|how)\b", msg.lower()) else "fr"


def T(l, fr, en):
    return en if l == "en" else fr


def run_rules(db, body, ctx):
    m, l, role = body.message, lang(body.message), body.role
    low = m.lower()
    code = CODE.search(m)
    if code:
        c = code.group(0).upper().replace("SCN", "SCN-").replace("--", "-")
        if role == "technician" and re.search(r"commenc|start|d[ée]but|en cours|begin", low):
            d = call_tool(db, "set_report_status", {"tracking_code": c, "status": "en_cours"}, ctx)
            return T(l, f"{c} est maintenant « en cours ».", f"{c} is now in progress.") if "error" not in d else T(l, "Code introuvable.", "Code not found.")
        if role == "technician" and re.search(r"termin|r[ée]solu|fini|done|fixed|resolved", low):
            d = call_tool(db, "set_report_status", {"tracking_code": c, "status": "resolu"}, ctx)
            return T(l, f"{c} est marqué comme résolu.", f"{c} marked as resolved.") if "error" not in d else T(l, "Code introuvable.", "Code not found.")
        d = call_tool(db, "get_report_status", {"tracking_code": c}, ctx)
        if "error" in d:
            return T(l, f"Je ne trouve pas {c}.", f"I can't find {c}.")
        txt = T(l, f"{c} : {d['type']}, urgence {d['urgency']}/5, statut « {d['status']} »" + (f", à {d['commune_name']}" if d.get("commune_name") else "") + ".",
                f"{c}: {d['type']}, urgency {d['urgency']}/5, status '{d['status']}'" + (f", in {d['commune_name']}" if d.get("commune_name") else "") + ".")
        if role == "technician":
            txt += f"\nItinéraire : https://www.google.com/maps/dir/?api=1&destination={d['lat']},{d['lon']}"
        return txt
    if role == "technician":
        if re.search(r"prochaine|next|t[âa]che|task|suivante", low):
            d = call_tool(db, "next_task", {}, ctx)
            if "message" in d:
                return d["message"]
            return T(l, f"Prochaine tâche : {d['tracking_code']} ({d['type']}, urgence {d['urgency']}/5, {d.get('commune_name') or d['commune']}).\nItinéraire : {d['directions_url']}",
                     f"Next task: {d['tracking_code']} ({d['type']}, urgency {d['urgency']}/5, {d.get('commune_name') or d['commune']}).\nDirections: {d['directions_url']}")
        return T(l, "Demandez « ma prochaine tâche », ou « itinéraire vers SCN-0142 », ou « SCN-0142 commencé / terminé ».",
                 "Ask 'my next task', 'directions to SCN-0142', or 'SCN-0142 started / done'.")
    if role == "admin":
        if re.search(r"silenc|silent|invisible", low):
            d = call_tool(db, "silent_communes", {}, ctx)
            names = ", ".join(f"{c['commune']} (IVT {c['ivt']})" for c in d["communes"][:5]) or "—"
            return T(l, f"{d['total_silent']} communes silencieuses (IVT < {d['threshold']}). Les plus silencieuses : {names}.",
                     f"{d['total_silent']} silent communes (IVT < {d['threshold']}). Quietest: {names}.")
        if re.search(r"critique|retard|overdue|critical", low):
            d = call_tool(db, "overdue_critical", {}, ctx)
            return T(l, f"{d['count']} alertes critiques non résolues depuis plus de {d['sla_hours']:.0f} h.",
                     f"{d['count']} critical alerts unresolved for more than {d['sla_hours']:.0f} h.")
        if re.search(r"r[ée]sum|semaine|week|summar", low):
            d = call_tool(db, "week_summary", {}, ctx)
            rate = f"{d['resolution_rate']*100:.0f} %" if d["resolution_rate"] is not None else "n/a"
            return T(l, f"7 derniers jours : {d['total']} signalements, {d['resolved']} résolus (taux {rate}), {d['critical_open']} critiques ouverts, {d['silent_communes']} communes silencieuses.",
                     f"Last 7 days: {d['total']} reports, {d['resolved']} resolved (rate {rate}), {d['critical_open']} critical open, {d['silent_communes']} silent communes.")
        return T(l, "Essayez : « Quelles communes sont silencieuses ? », « Combien d'alertes critiques en retard ? », « Résume la semaine ».",
                 "Try: 'Which communes are silent?', 'How many critical alerts are overdue?', 'Summarize the week'.")
    # citoyen
    if re.search(r"apr[èe]s|what happens|combien de temps|how long|d[ée]lai|se plaindre|complain|r[ée]clam", low):
        return T(l, "Après votre signalement, il est classé automatiquement, regroupé avec les doublons puis transmis à un technicien selon son urgence. Vous recevez un code de suivi (SCN-xxxx) pour connaître son état. Les délais dépendent de l'urgence ; pour une réclamation, contactez le service de votre commune.",
                 "After you report, it is classified automatically, grouped with duplicates and sent to a technician by urgency. You get a tracking code (SCN-xxxx). Timing depends on urgency; for complaints, contact your commune's office.")
    typ = next((t for t, rx in KW.items() if re.search(rx, low)), None)
    if typ:
        ctx2 = dict(ctx)
        d = call_tool(db, "create_report", {"type": typ, "urgency": 4 if re.search(DANGER, low) else 3, "text": m, "place": m}, ctx2)
        if d.get("error") == "need_location":
            return T(l, "Dans quelle commune ou quel quartier ? Vous pouvez aussi partager votre position, et ajouter une photo.",
                     "Which commune or neighbourhood? You can also share your location and add a photo.")
        if "tracking_code" in d:
            ctx["created"] = d["tracking_code"]
            return T(l, f"Signalement enregistré ({typ}). Votre numéro de suivi : {d['tracking_code']}. Demandez « où est {d['tracking_code']} ? » pour connaître son état.",
                     f"Report saved ({typ}). Your tracking number: {d['tracking_code']}. Ask 'where is {d['tracking_code']}?' for its status.")
    return T(l, "Décrivez le problème (ex. « gros trou près de l'école à Assilah »), ou donnez un code de suivi (SCN-0142).",
             "Describe the problem (e.g. 'big hole near the school in Assilah') or give a tracking code (SCN-0142).")


# ---------------------------------------------------------------- point d'entrée
def handle_chat(db, body: ChatIn):
    ctx = {"role": body.role, "session": body.session_id, "technician": body.technician_id,
           "lat": body.lat, "lon": body.lon}
    mode = "rules"
    reply = None
    if os.getenv("ANTHROPIC_API_KEY") and os.getenv("CHAT_MODE", "auto") != "rules":
        try:
            reply, mode = run_llm(db, body, ctx), "llm"
        except Exception as e:
            print("LLM indisponible, bascule en mode règles :", repr(e))
    if reply is None:
        reply = run_rules(db, body, ctx)
    return {"reply": reply, "tracking_code": ctx.get("created"), "mode": mode}
