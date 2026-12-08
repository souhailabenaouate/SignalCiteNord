import os
from datetime import datetime, timezone
from sqlalchemy import create_engine, Column, Integer, String, Float, DateTime, Text
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./signalcite.db")
_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False)
Base = declarative_base()


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Report(Base):
    """Table reports du contrat d'interface. `commune` = commune_code (même clé que la table ivt)."""
    __tablename__ = "reports"
    id = Column(Integer, primary_key=True, autoincrement=True)
    id_anon = Column(String(32), index=True, nullable=False)
    type = Column(String(20), index=True, nullable=False)
    urgency = Column(Integer, index=True, nullable=False)
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    commune = Column(String(20), index=True)
    text = Column(Text)
    media_url = Column(String(500))
    cluster_id = Column(String(40), index=True)
    timestamp = Column(DateTime, default=_now, index=True)
    # --- ajouts (chatbot / suivi) : purement additifs, le contrat d'origine est conservé
    status = Column(String(12), default="ouvert", index=True)       # ouvert | en_cours | resolu
    tracking_code = Column(String(12), unique=True, index=True)     # SCN-0142
    assigned_to = Column(String(40))
    resolved_at = Column(DateTime)
    owner = Column(String(120), index=True)   # email du citoyen connecté (NULL = anonyme)


class Ivt(Base):
    """Table ivt du contrat (alimentée par le Membre 3)."""
    __tablename__ = "ivt"
    commune_code = Column(String(20), primary_key=True)
    expected = Column(Float, nullable=False)
    received = Column(Integer, default=0)
    ivt = Column(Float)
    internet_access = Column(Float)
    precarity = Column(Float)


def init_db():
    Base.metadata.create_all(engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()