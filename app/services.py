"""Logique métier partagée par l'API et le chatbot."""
import hashlib
import hmac
import math
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Optional

from .db import Ivt, Report
from .geo import assign_commune, commune_names, recluster

STATUSES = ("ouvert", "en_cours", "resolu")
SLA_HOURS = float(os.getenv("SLA_HOURS", "48"))


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def anonymize(phone: str) -> str:
    salt = os.getenv("ANON_SALT", "dev-salt-a-changer").encode()
    return hmac.new(salt, phone.strip().encode(), hashlib.sha256).hexdigest()[:16]


def make_report(db, *, type, urgency, lat, lon, text=None, media_url=None, id_anon="anonyme", timestamp=None):
    r = Report(id_anon=id_anon, type=type, urgency=urgency, lat=lat, lon=lon,
               commune=assign_commune(lat, lon), text=text, media_url=media_url, status="ouvert")
    if timestamp:
        r.timestamp = timestamp
    db.add(r)
    db.commit()
    r.tracking_code = f"SCN-{r.id:04d}"
    db.commit()
    recluster(db, type)
    db.refresh(r)
    return r


def ensure_tracking_codes(db):
    for r in db.query(Report).filter(Report.tracking_code.is_(None)).all():
        r.tracking_code = f"SCN-{r.id:04d}"
    db.commit()


def report_dict(r):
    return {"tracking_code": r.tracking_code, "type": r.type, "urgency": r.urgency, "status": r.status,
            "commune": r.commune, "commune_name": commune_names().get(r.commune), "text": r.text,
            "lat": r.lat, "lon": r.lon, "assigned_to": r.assigned_to,
            "created": r.timestamp.isoformat() if r.timestamp else None,
            "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None}


def get_by_code(db, code):
    return db.query(Report).filter(Report.tracking_code == (code or "").upper().strip()).first()


def set_status(db, code, status=None, assigned_to=None):
    r = get_by_code(db, code)
    if not r:
        return None
    if status:
        r.status = status
        r.resolved_at = now() if status == "resolu" else None
    if assigned_to:
        r.assigned_to = assigned_to
    db.commit()
    return r


def compute_ivt(db, source="live"):
    counts = Counter(c for (c,) in db.query(Report.commune).all() if c)
    names = commune_names()
    out = []
    for row in db.query(Ivt).all():
        live = counts.get(row.commune_code, 0)
        live_ivt = round(live / row.expected, 3) if row.expected else None
        out.append({
            "commune_code": row.commune_code, "commune_name": names.get(row.commune_code),
            "expected": row.expected,
            "received": live if source == "live" else row.received,
            "ivt": live_ivt if source == "live" else row.ivt,
            "internet_access": row.internet_access, "precarity": row.precarity,
            "received_table": row.received, "ivt_table": row.ivt,
        })
    return sorted(out, key=lambda d: (d["ivt"] is None, d["ivt"]))


def silent_communes(db, threshold=0.3, limit=10, source="live"):
    rows = [d for d in compute_ivt(db, source) if d["ivt"] is not None and d["ivt"] < threshold]
    return {"threshold": threshold, "total_silent": len(rows), "communes": [
        {"commune": d["commune_name"] or d["commune_code"], "ivt": d["ivt"], "expected": d["expected"],
         "received": d["received"], "internet_access": d["internet_access"], "precarity": d["precarity"]}
        for d in rows[:limit]]}


def overdue_critical(db, sla_hours=None, min_urgency=4):
    sla = timedelta(hours=sla_hours or SLA_HOURS)
    limit_t = now() - sla
    rows = (db.query(Report).filter(Report.urgency >= min_urgency, Report.status != "resolu", Report.timestamp < limit_t)
            .order_by(Report.urgency.desc(), Report.timestamp.asc()).all())
    return {"sla_hours": sla.total_seconds() / 3600, "count": len(rows), "oldest": [report_dict(r) for r in rows[:5]]}


def week_summary(db):
    since = now() - timedelta(days=7)
    rows = db.query(Report).filter(Report.timestamp >= since).all()
    resolved = sum(1 for r in rows if r.status == "resolu")
    by_type = Counter(r.type for r in rows)
    by_commune = Counter(commune_names().get(r.commune, r.commune) for r in rows)
    return {"period_days": 7, "total": len(rows), "resolved": resolved,
            "resolution_rate": round(resolved / len(rows), 2) if rows else None,
            "critical_open": sum(1 for r in rows if r.urgency >= 4 and r.status != "resolu"),
            "by_type": dict(by_type), "top_communes": by_commune.most_common(3),
            "silent_communes": silent_communes(db)["total_silent"]}


def _km(lat1, lon1, lat2, lon2):
    p = math.pi / 180
    a = math.sin((lat2 - lat1) * p / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lon2 - lon1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(a))


def next_task(db, technician: Optional[str] = None, lat=None, lon=None):
    q = db.query(Report).filter(Report.status.in_(("ouvert", "en_cours")))
    rows = [r for r in q.all() if not r.assigned_to or not technician or r.assigned_to == technician]
    if not rows:
        return {"message": "Aucune tâche ouverte."}

    def key(r):
        d = _km(lat, lon, r.lat, r.lon) if lat is not None and lon is not None else 0
        return (-r.urgency, d, r.timestamp)
    r = sorted(rows, key=key)[0]
    d = report_dict(r)
    d["distance_km"] = round(_km(lat, lon, r.lat, r.lon), 1) if lat is not None and lon is not None else None
    d["directions_url"] = f"https://www.google.com/maps/dir/?api=1&destination={r.lat},{r.lon}"
    return d
