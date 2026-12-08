import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Echo, l'assistant SignalCité — bouton flottant (mascotte Echo) + panneau de discussion.
 * Aucune dépendance autre que React 17+. Parle à l'API FastAPI : POST {apiUrl}/chat
 *
 * Usage :
 *   <ChatWidget apiUrl={import.meta.env.VITE_API_URL} role="citizen" />
 *   <ChatWidget role="technician" technicianId="tech1" />
 *   <ChatWidget role="admin" />
 *   <ChatWidget allowRoleSwitch />            // démo : sélecteur de rôle dans l'en-tête
 *
 * Props : apiUrl, role, technicianId, lang ("fr" | "en" | "ar"), theme ("auto" | "light" | "dark"),
 *         allowRoleSwitch, defaultOpen, location ({ lat, lon } si l'app connaît déjà la position)
 */

const ROLES = ["citizen", "technician", "admin"];
const CODE_OR_URL = /(https?:\/\/[^\s)]+|SCN-\d{3,6})/gi;

const STR = {
  fr: {
    title: "Echo",
    sub: "Assistant SignalCité",
    open: "Ouvrir Echo, l'assistant SignalCité",
    close: "Fermer Echo",
    placeholder: "Écrivez votre message…",
    send: "Envoyer",
    share: "Partager ma position",
    shared: "Position partagée",
    unshare: "Retirer la position",
    geoDenied: "Le navigateur a refusé l'accès à la position. Autorisez-le dans les réglages du site.",
    error: "Impossible de joindre l'assistant. Vérifiez la connexion puis renvoyez votre message.",
    roles: { citizen: "Citoyen", technician: "Technicien", admin: "Admin" },
    roleLabel: "Profil",
    status: (c) => `Où est ${c} ?`,
    greet: {
      citizen: "Salut, je suis Echo ! Décrivez le problème et le lieu (ex. « gros trou près de l'école à Assilah »). Je crée le signalement et je vous donne un numéro de suivi.",
      technician: "Salut, je suis Echo ! Demandez votre prochaine tâche, un itinéraire, ou changez le statut d'un signalement.",
      admin: "Salut, je suis Echo ! Posez une question sur les données : communes silencieuses, alertes en retard, bilan de la semaine.",
    },
    chips: {
      citizen: ["Il y a un gros trou près de l'école", "Que se passe-t-il après mon signalement ?"],
      technician: ["Ma prochaine tâche"],
      admin: ["Quelles communes sont silencieuses ?", "Combien d'alertes critiques en retard ?", "Résume la semaine"],
    },
  },
  en: {
    title: "Echo",
    sub: "SignalCité assistant",
    open: "Open Echo, the SignalCité assistant",
    close: "Close Echo",
    placeholder: "Type your message…",
    send: "Send",
    share: "Share my location",
    shared: "Location shared",
    unshare: "Remove location",
    geoDenied: "The browser blocked location access. Allow it in the site settings.",
    error: "Can't reach the assistant. Check your connection, then send your message again.",
    roles: { citizen: "Citizen", technician: "Technician", admin: "Admin" },
    roleLabel: "Profile",
    status: (c) => `Where is ${c}?`,
    greet: {
      citizen: "Hi, I'm Echo! Describe the problem and where it is (e.g. “big hole near the school in Assilah”). I'll file the report and give you a tracking number.",
      technician: "Hi, I'm Echo! Ask for your next task, directions, or update a report's status.",
      admin: "Hi, I'm Echo! Ask about the data: silent communes, overdue alerts, this week's summary.",
    },
    chips: {
      citizen: ["There is a big hole near the school", "What happens after I report?"],
      technician: ["What's my next task?"],
      admin: ["Which communes are silent?", "How many critical alerts are overdue?", "Summarize the week"],
    },
  },
  ar: {
    title: "إيكو",
    sub: "مساعد سيڭنال سيتي",
    open: "فتح إيكو، مساعد سيڭنال سيتي",
    close: "إغلاق إيكو",
    placeholder: "اكتب رسالتك…",
    send: "إرسال",
    share: "مشاركة موقعي",
    shared: "تمت مشاركة الموقع",
    unshare: "إزالة الموقع",
    geoDenied: "رفض المتصفح الوصول إلى الموقع. اسمح به من إعدادات الموقع.",
    error: "تعذر الوصول إلى المساعد. تحقق من الاتصال ثم أعد إرسال رسالتك.",
    roles: { citizen: "مواطن", technician: "تقني", admin: "مسؤول" },
    roleLabel: "الصفة",
    status: (c) => `أين وصل ${c}؟`,
    greet: {
      citizen: "مرحبا، أنا إيكو! صف المشكل والمكان (مثلا: «حفرة كبيرة قرب المدرسة في أصيلة»). سأسجل البلاغ وأعطيك رقم تتبع.",
      technician: "مرحبا، أنا إيكو! اطلب مهمتك التالية أو المسار أو غيّر حالة بلاغ.",
      admin: "مرحبا، أنا إيكو! اسأل عن المعطيات: الجماعات الصامتة، الإنذارات المتأخرة، حصيلة الأسبوع.",
    },
    chips: {
      citizen: ["هناك حفرة كبيرة قرب المدرسة", "ماذا يحدث بعد البلاغ؟"],
      technician: ["مهمتي التالية"],
      admin: ["ما هي الجماعات الصامتة؟", "كم عدد الإنذارات الحرجة المتأخرة؟", "لخص الأسبوع"],
    },
  },
};

const CSS = `
.sc-root{--sc-bg:#F3F6FC;--sc-surface:#fff;--sc-text:#000741;--sc-muted:#4a5578;--sc-line:#d6dbe8;
--sc-bot:#E6EDF9;--sc-user:#062A78;--sc-on-user:#fff;--sc-accent:#EEDD55;--sc-on-accent:#000741;--sc-sea:#095BAF;--sc-warn:#E9AD17;
position:fixed;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));z-index:2147483000;
font-family:"Plus Jakarta Sans","Noto Sans Arabic",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--sc-text);box-sizing:border-box}
.sc-root[dir=rtl]{right:auto;left:max(16px,env(safe-area-inset-left))}
.sc-root *,.sc-root *::before,.sc-root *::after{box-sizing:border-box}
.sc-dark{--sc-bg:#050C4A;--sc-surface:#0a1450;--sc-text:#EFF0F0;--sc-muted:#a9b3d6;--sc-line:#1b2a70;--sc-bot:#14206a;
--sc-user:#095BAF;--sc-on-user:#fff;--sc-accent:#EEDD55;--sc-on-accent:#000741;--sc-sea:#7db8f0}
@media (prefers-color-scheme:dark){.sc-auto{--sc-bg:#050C4A;--sc-surface:#0a1450;--sc-text:#EFF0F0;--sc-muted:#a9b3d6;--sc-line:#1b2a70;--sc-bot:#14206a;
--sc-user:#095BAF;--sc-on-user:#fff;--sc-accent:#EEDD55;--sc-on-accent:#000741;--sc-sea:#7db8f0}}
.sc-launch{display:flex;align-items:center;gap:10px;height:58px;padding:0 20px 0 6px;border-radius:999px;cursor:pointer;
background:linear-gradient(135deg,#062A78,#000741);color:#fff;font:700 15px/1 inherit;font-family:inherit;border:2px solid var(--sc-accent);box-shadow:0 10px 28px rgba(0,7,65,.45);
transition:transform .15s,filter .15s}
.sc-launch:hover{filter:brightness(1.1)}.sc-launch:active{transform:scale(.96)}
.sc-bub{position:relative;flex:none;width:46px;height:46px;border-radius:50%;background:#fff;display:grid;place-items:center;animation:sc-float 3.4s ease-in-out infinite}
.sc-bub img{width:38px;height:38px;object-fit:contain;display:block}
.sc-bub::after{content:"";position:absolute;right:0;bottom:1px;width:11px;height:11px;border-radius:50%;background:#22c55e;border:2px solid #fff}
@keyframes sc-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.sc-panel{position:absolute;bottom:72px;right:0;width:min(392px,calc(100vw - 32px));height:min(620px,calc(var(--sc-vh,100dvh) - 112px));display:flex;flex-direction:column;
background:var(--sc-bg);border:1px solid var(--sc-line);border-radius:26px;overflow:hidden;box-shadow:0 22px 56px rgba(0,7,65,.4);
animation:sc-in .18s ease-out}
.sc-root[dir=rtl] .sc-panel{right:auto;left:0}
@keyframes sc-in{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}
.sc-head{display:flex;align-items:center;gap:10px;padding:12px 12px 12px 14px;background:linear-gradient(135deg,#062A78,#000741);color:#fff}
.sc-av{position:relative;flex:none;width:44px;height:44px;border-radius:50%;background:#fff;display:grid;place-items:center}
.sc-av img{width:36px;height:36px;object-fit:contain;display:block}
.sc-av::after{content:"";position:absolute;right:0;bottom:1px;width:11px;height:11px;border-radius:50%;background:#22c55e;border:2px solid #062A78}
.sc-ttl{flex:1;min-width:0;display:grid;line-height:1.2}
.sc-ttl h2{margin:0;font-size:17px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-ttl small{font-size:12px;color:#b8c9ff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-head select{font:inherit;font-size:13px;color:#fff;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);border-radius:8px;padding:5px 8px;max-width:130px}
.sc-head select option{color:#000741}
.sc-icon{display:grid;place-items:center;width:34px;height:34px;border:0;border-radius:50%;background:rgba(255,255,255,.12);color:#fff;cursor:pointer}
.sc-icon:hover{background:rgba(255,255,255,.24)}
.sc-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;overscroll-behavior:contain}
.sc-msg{max-width:86%;padding:9px 12px;border-radius:16px;font-size:14.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.sc-line{display:flex;align-items:flex-end;gap:8px;align-self:flex-start;max-width:94%}
.sc-line .sc-msg{max-width:none}
.sc-mini{flex:none;width:28px;height:28px;border-radius:50%;background:#fff;border:1px solid var(--sc-line);display:grid;place-items:center}
.sc-mini img{width:22px;height:22px;object-fit:contain;display:block}
.sc-bot{align-self:flex-start;background:var(--sc-bot);border-end-start-radius:4px}
.sc-user{align-self:flex-end;background:var(--sc-user);color:var(--sc-on-user);border-end-end-radius:4px}
.sc-err{background:transparent;border:1px solid var(--sc-warn);color:var(--sc-text)}
.sc-msg a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.sc-code{display:inline-block;margin:0 1px;padding:0 6px;border:1px dashed var(--sc-sea);border-radius:6px;background:transparent;color:inherit;
font:inherit;font-weight:700;font-variant-numeric:tabular-nums;cursor:pointer}
.sc-code:hover{background:var(--sc-surface)}
.sc-dots{display:inline-flex;gap:4px;align-items:center;height:20px}
.sc-dots i{width:6px;height:6px;border-radius:50%;background:var(--sc-muted);animation:sc-b 1s infinite ease-in-out}
.sc-dots i:nth-child(2){animation-delay:.15s}.sc-dots i:nth-child(3){animation-delay:.3s}
@keyframes sc-b{0%,80%,100%{opacity:.3}40%{opacity:1}}
.sc-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 14px 10px}
.sc-chip{border:1px solid var(--sc-line);background:var(--sc-surface);color:var(--sc-text);border-radius:999px;padding:7px 13px;font:inherit;font-size:13px;cursor:pointer}
.sc-chip:hover{border-color:var(--sc-sea)}
.sc-foot{padding:10px 12px 12px;background:var(--sc-surface);border-top:1px solid var(--sc-line);display:flex;flex-direction:column;gap:8px}
.sc-geo{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--sc-muted)}
.sc-geo button{border:0;background:none;color:var(--sc-sea);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;padding:0;text-decoration:underline;text-underline-offset:2px}
.sc-row{display:flex;gap:8px}
.sc-row input{flex:1;min-width:0;height:44px;padding:0 14px;border:1px solid var(--sc-line);border-radius:22px;background:var(--sc-bg);color:var(--sc-text);font:inherit;font-size:16px}
.sc-row input::placeholder{color:var(--sc-muted)}
.sc-send{height:44px;padding:0 18px;border:0;border-radius:22px;background:linear-gradient(135deg,#EEDD55,#E9AD17);color:#000741;font:inherit;font-size:14.5px;font-weight:800;cursor:pointer}
.sc-send:disabled{opacity:.45;cursor:default}
.sc-root :focus-visible{outline:2px solid var(--sc-sea);outline-offset:2px}
.sc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (max-width:480px){.sc-launch .sc-label{display:none}.sc-launch{padding:0 5px;height:62px}.sc-bub{width:50px;height:50px}.sc-bub img{width:42px;height:42px}
.sc-panel{bottom:76px;width:calc(100vw - 24px);height:min(620px,calc(var(--sc-vh,100dvh) - 104px))}.sc-root{right:max(12px,env(safe-area-inset-right))}.sc-root[dir=rtl]{left:max(12px,env(safe-area-inset-left))}}
@media (prefers-reduced-motion:reduce){.sc-panel,.sc-bub{animation:none}.sc-dots i{animation:none;opacity:.7}}
`;

function sessionId() {
  try {
    let id = sessionStorage.getItem("sc_session");
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2);
      sessionStorage.setItem("sc_session", id);
    }
    return id;
  } catch {
    return "web-" + String(Math.random()).slice(2, 10);
  }
}

function Rich({ text, onCode }) {
  const parts = text.split(CODE_OR_URL);
  return parts.map((p, i) => {
    if (/^SCN-\d+$/i.test(p)) {
      return (
        <button key={i} type="button" className="sc-code" onClick={() => onCode(p.toUpperCase())}>
          {p.toUpperCase()}
        </button>
      );
    }
    if (/^https?:\/\//i.test(p)) {
      return (
        <a key={i} href={p} target="_blank" rel="noopener noreferrer">
          {p.includes("google.com/maps") ? "Itinéraire / Directions" : p}
        </a>
      );
    }
    return p;
  });
}

export default function ChatWidget({
  apiUrl = "http://localhost:8000",
  role: roleProp = "citizen",
  technicianId,
  lang = "fr",
  theme = "auto",
  allowRoleSwitch = false,
  defaultOpen = false,
  location,
}) {
  const t = STR[lang] || STR.fr;
  const [open, setOpen] = useState(defaultOpen);
  const [role, setRole] = useState(ROLES.includes(roleProp) ? roleProp : "citizen");
  const [threads, setThreads] = useState({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [coords, setCoords] = useState(location || null);
  const [geoMsg, setGeoMsg] = useState("");
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const session = useMemo(sessionId, []);
  const idRef = useRef(0);

  useEffect(() => setRole(ROLES.includes(roleProp) ? roleProp : "citizen"), [roleProp]);
  useEffect(() => { if (location) setCoords(location); }, [location]);

  const thread = threads[role] || [{ id: "greet", from: "bot", greeting: true, text: t.greet[role] }];
  const hasUserMsg = thread.some((m) => m.from === "user");

  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus();
  }, [open, role]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [thread.length, busy, open]);

  const push = useCallback((r, msg) => {
    setThreads((prev) => {
      const base = prev[r] || [{ id: "greet", from: "bot", greeting: true, text: t.greet[r] }];
      return { ...prev, [r]: [...base, { id: ++idRef.current, ...msg }] };
    });
  }, [t]);

  const send = useCallback(async (raw) => {
    const text = (raw ?? draft).trim();
    if (!text || busy) return;
    const r = role;
    let history = thread
      .filter((m) => !m.greeting && !m.error)
      .slice(-10)
      .map((m) => ({ role: m.from === "user" ? "user" : "assistant", content: m.text }));
    while (history.length && history[0].role !== "user") history.shift();
    setDraft("");
    push(r, { from: "user", text });
    setBusy(true);
    try {
      const res = await fetch(`${apiUrl.replace(/\/$/, "")}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          role: r,
          session_id: session,
          technician_id: technicianId || null,
          lat: coords ? coords.lat : null,
          lon: coords ? coords.lon : null,
          history,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      push(r, { from: "bot", text: data.reply });
    } catch {
      push(r, { from: "bot", error: true, text: t.error });
    } finally {
      setBusy(false);
    }
  }, [apiUrl, busy, coords, draft, push, role, session, t, technicianId, thread]);

  const shareLocation = () => {
    setGeoMsg("");
    if (!navigator.geolocation) return setGeoMsg(t.geoDenied);
    navigator.geolocation.getCurrentPosition(
      (p) => setCoords({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => setGeoMsg(t.geoDenied),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const themeClass = theme === "dark" ? "sc-dark" : theme === "light" ? "" : "sc-auto";

  return (
    <div className={`sc-root ${themeClass}`} dir={lang === "ar" ? "rtl" : "ltr"}>
      <style>{CSS}</style>

      {open && (
        <section className="sc-panel" role="dialog" aria-label={t.title}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          <header className="sc-head">
            <span className="sc-av" aria-hidden="true"><img src="/echo.png" alt="" /></span>
            <div className="sc-ttl"><h2>{t.title}</h2><small>{t.sub}</small></div>
            {allowRoleSwitch && (
              <select aria-label={t.roleLabel} value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLES.map((r) => <option key={r} value={r}>{t.roles[r]}</option>)}
              </select>
            )}
            <button type="button" className="sc-icon" aria-label={t.close} onClick={() => setOpen(false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </header>

          <div className="sc-log" ref={logRef} aria-live="polite">
            {thread.map((m) => (m.from === "user" ? (
              <div key={m.id} dir="auto" className="sc-msg sc-user">
                <Rich text={m.text} onCode={(c) => send(t.status(c))} />
              </div>
            ) : (
              <div key={m.id} className="sc-line">
                <span className="sc-mini" aria-hidden="true"><img src="/echo.png" alt="" /></span>
                <div dir="auto" className={`sc-msg ${m.error ? "sc-bot sc-err" : "sc-bot"}`}>
                  <Rich text={m.text} onCode={(c) => send(t.status(c))} />
                </div>
              </div>
            )))}
            {busy && (
              <div className="sc-line" role="status">
                <span className="sc-mini" aria-hidden="true"><img src="/echo.png" alt="" /></span>
                <div className="sc-msg sc-bot">
                  <span className="sc-dots" aria-hidden="true"><i /><i /><i /></span>
                  <span className="sc-sr">…</span>
                </div>
              </div>
            )}
          </div>

          {!hasUserMsg && (
            <div className="sc-chips">
              {t.chips[role].map((c) => (
                <button key={c} type="button" className="sc-chip" onClick={() => send(c)}>{c}</button>
              ))}
            </div>
          )}

          <div className="sc-foot">
            {role !== "admin" && (
              <div className="sc-geo">
                {coords ? (
                  <>
                    <span>📍 {t.shared}</span>
                    <button type="button" onClick={() => setCoords(null)}>{t.unshare}</button>
                  </>
                ) : (
                  <button type="button" onClick={shareLocation}>📍 {t.share}</button>
                )}
                {geoMsg && <span role="alert">{geoMsg}</span>}
              </div>
            )}
            <form className="sc-row" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} dir="auto"
                placeholder={t.placeholder} aria-label={t.placeholder} enterKeyHint="send" autoComplete="off" />
              <button type="submit" className="sc-send" disabled={busy || !draft.trim()}>{t.send}</button>
            </form>
          </div>
        </section>
      )}

      <button type="button" className="sc-launch" aria-expanded={open} aria-label={open ? t.close : t.open}
        onClick={() => setOpen((o) => !o)}>
        <span className="sc-bub" aria-hidden="true"><img src="/echo.png" alt="" /></span>
        <span className="sc-label">{t.title}</span>
      </button>
    </div>
  );
}
