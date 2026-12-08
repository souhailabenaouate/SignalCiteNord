from dotenv import load_dotenv

load_dotenv()  # doit rester AVANT les imports de l'app

from datetime import datetime
from typing import Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from . import services as svc
from .auth import router as auth_router, citizen_from_header
from .chat import ChatIn, handle_chat
from .db import Report, get_db, init_db

TYPES = Literal["dechets", "voirie", "eclairage", "eau", "littoral", "autre"]

app = FastAPI(title="SignalCité Nord API", version="1.1")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(auth_router)


@app.on_event("startup")
def _startup():
    init_db()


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
    status: Optional[str] = None
    tracking_code: Optional[str] = None
    assigned_to: Optional[str] = None
    model_config = {"from_attributes": True}


class StatusIn(BaseModel):
    status: Optional[Literal["ouvert", "en_cours", "resolu"]] = None
    assigned_to: Optional[str] = None


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/reports", response_model=ReportOut, status_code=201)
def create_report(body: ReportIn, db: Session = Depends(get_db),
                  citizen: Optional[str] = Depends(citizen_from_header)):
    ident = body.id_anon or (svc.anonymize(body.phone) if body.phone else "anonyme")
    r = svc.make_report(db, type=body.type, urgency=body.urgency, lat=body.lat, lon=body.lon,
                        text=body.text, media_url=body.media_url, id_anon=ident, timestamp=body.timestamp)
    if citizen:  # connecté : on rattache au compte ; sinon owner reste NULL
        r.owner = citizen
        db.commit()
        db.refresh(r)
    return r


@app.get("/reports", response_model=list[ReportOut])
def list_reports(
    type: Optional[TYPES] = None,
    urgency_min: int = Query(1, ge=1, le=5),
    commune: Optional[str] = None,
    status: Optional[Literal["ouvert", "en_cours", "resolu"]] = None,
    limit: int = Query(1000, ge=1, le=10000),
    db: Session = Depends(get_db),
):
    q = db.query(Report).filter(Report.urgency >= urgency_min)
    if type:
        q = q.filter(Report.type == type)
    if commune:
        q = q.filter(Report.commune == commune)
    if status:
        q = q.filter(Report.status == status)
    return q.order_by(Report.timestamp.desc()).limit(limit).all()


# IMPORTANT : cette route doit rester AVANT /reports/{code}, sinon "mine" serait pris pour un code
@app.get("/reports/mine", response_model=list[ReportOut])
def my_reports(db: Session = Depends(get_db), citizen: Optional[str] = Depends(citizen_from_header)):
    if not citizen:
        raise HTTPException(401, "Connexion requise.")
    return db.query(Report).filter(Report.owner == citizen).order_by(Report.timestamp.desc()).all()


@app.get("/reports/{code}", response_model=ReportOut)
def get_report(code: str, db: Session = Depends(get_db)):
    r = svc.get_by_code(db, code)
    if not r:
        raise HTTPException(404, "Signalement introuvable")
    return r


@app.patch("/reports/{code}", response_model=ReportOut)
def update_report(code: str, body: StatusIn, db: Session = Depends(get_db)):
    r = svc.set_status(db, code, body.status, body.assigned_to)
    if not r:
        raise HTTPException(404, "Signalement introuvable")
    return r


@app.get("/priorities")
def priorities(limit: int = Query(50, ge=1, le=500), db: Session = Depends(get_db)):
    """File de priorités (signalements non résolus) : un doublon groupé = une ligne, classée par urgence puis nombre de signalements."""
    from collections import Counter
    rows = db.query(Report).filter(Report.status != "resolu").all()
    sizes = Counter(r.cluster_id for r in rows if r.cluster_id)
    best = {}
    for r in rows:
        key = r.cluster_id or f"solo-{r.id}"
        if key not in best or r.urgency > best[key].urgency:
            best[key] = r
    out = []
    for r in best.values():
        n = sizes.get(r.cluster_id, 1) if r.cluster_id else 1
        out.append({
            "id": r.id, "tracking_code": r.tracking_code, "status": r.status, "type": r.type, "urgency": r.urgency,
            "lat": r.lat, "lon": r.lon, "commune": r.commune, "text": r.text, "media_url": r.media_url,
            "cluster_id": r.cluster_id, "n_reports": n, "timestamp": r.timestamp,
        })
    out.sort(key=lambda d: (d["urgency"], d["n_reports"], d["timestamp"]), reverse=True)
    out = out[:limit]
    for i, d in enumerate(out, 1):
        d["rank"] = i
    return out


@app.get("/ivt")
def get_ivt(source: Literal["live", "table"] = "live", db: Session = Depends(get_db)):
    """source=live : `received` recompté depuis reports. source=table : valeurs officielles du Membre 3."""
    return svc.compute_ivt(db, source)


@app.get("/stats")
def stats(db: Session = Depends(get_db)):
    return {"silent": svc.silent_communes(db), "overdue_critical": svc.overdue_critical(db), "week": svc.week_summary(db)}


@app.get("/tasks/next")
def tasks_next(technician: Optional[str] = None, lat: Optional[float] = None, lon: Optional[float] = None,
               db: Session = Depends(get_db)):
    return svc.next_task(db, technician, lat, lon)


@app.post("/chat")
def chat(body: ChatIn, db: Session = Depends(get_db)):
    """Assistant SignalCité. role = citizen | technician | admin."""
    return handle_chat(db, body)