import hashlib
import hmac
import os
from collections import Counter
from datetime import datetime
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .db import Ivt, Report, get_db, init_db
from .geo import assign_commune, recluster

TYPES = Literal["dechets", "voirie", "eclairage", "eau", "littoral"]

app = FastAPI(title="SignalCité Nord API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
def _startup():
    init_db()


def anonymize(phone: str) -> str:
    """Hachage salé (HMAC-SHA256). Le numéro lui-même n'est jamais stocké."""
    salt = os.getenv("ANON_SALT", "dev-salt-a-changer").encode()
    return hmac.new(salt, phone.strip().encode(), hashlib.sha256).hexdigest()[:16]


class ReportIn(BaseModel):
    type: TYPES
    urgency: int = Field(ge=1, le=5)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    text: Optional[str] = None
    media_url: Optional[str] = None
    phone: Optional[str] = Field(None, description="Numéro WhatsApp : haché puis jeté, jamais stocké")
    id_anon: Optional[str] = Field(None, description="Si le bot a déjà haché lui-même")
    timestamp: Optional[datetime] = None


class ReportOut(BaseModel):
    id: int
    id_anon: str
    type: str
    urgency: int
    lat: float
    lon: float
    commune: Optional[str]
    text: Optional[str]
    media_url: Optional[str]
    cluster_id: Optional[str]
    timestamp: datetime
    model_config = {"from_attributes": True}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/reports", response_model=ReportOut, status_code=201)
def create_report(body: ReportIn, db: Session = Depends(get_db)):
    ident = body.id_anon or (anonymize(body.phone) if body.phone else "anonyme")
    r = Report(
        id_anon=ident, type=body.type, urgency=body.urgency, lat=body.lat, lon=body.lon,
        commune=assign_commune(body.lat, body.lon), text=body.text, media_url=body.media_url,
    )
    if body.timestamp:
        r.timestamp = body.timestamp
    db.add(r)
    db.commit()
    recluster(db, body.type)
    db.refresh(r)
    return r


@app.get("/reports", response_model=list[ReportOut])
def list_reports(
    type: Optional[TYPES] = None,
    urgency_min: int = Query(1, ge=1, le=5),
    commune: Optional[str] = None,
    limit: int = Query(1000, ge=1, le=10000),
    db: Session = Depends(get_db),
):
    q = db.query(Report).filter(Report.urgency >= urgency_min)
    if type:
        q = q.filter(Report.type == type)
    if commune:
        q = q.filter(Report.commune == commune)
    return q.order_by(Report.timestamp.desc()).limit(limit).all()


@app.get("/priorities")
def priorities(limit: int = Query(50, ge=1, le=500), db: Session = Depends(get_db)):
    """File de priorités : un doublon groupé = une seule ligne, classée par urgence puis nombre de signalements."""
    rows = db.query(Report).all()
    sizes = Counter(r.cluster_id for r in rows if r.cluster_id)
    best = {}
    for r in rows:
        key = r.cluster_id or f"solo-{r.id}"
        if key not in best or r.urgency > best[key].urgency:
            best[key] = r
    out = []
    for key, r in best.items():
        n = sizes.get(r.cluster_id, 1) if r.cluster_id else 1
        out.append({
            "id": r.id, "type": r.type, "urgency": r.urgency, "lat": r.lat, "lon": r.lon,
            "commune": r.commune, "text": r.text, "media_url": r.media_url,
            "cluster_id": r.cluster_id, "n_reports": n, "timestamp": r.timestamp,
        })
    out.sort(key=lambda d: (d["urgency"], d["n_reports"], d["timestamp"]), reverse=True)
    out = out[:limit]
    for i, d in enumerate(out, 1):
        d["rank"] = i
    return out


@app.get("/ivt")
def get_ivt(db: Session = Depends(get_db)):
    """IVT par commune. `received` est recompté en direct depuis reports ; expected/internet/précarité viennent du Membre 3."""
    counts = Counter(c for (c,) in db.query(Report.commune).all() if c)
    out = []
    for row in db.query(Ivt).all():
        received = counts.get(row.commune_code, 0)
        out.append({
            "commune_code": row.commune_code, "expected": row.expected, "received": received,
            "ivt": round(received / row.expected, 3) if row.expected else None,
            "internet_access": row.internet_access, "precarity": row.precarity,
        })
    return sorted(out, key=lambda d: (d["ivt"] is None, d["ivt"]))
