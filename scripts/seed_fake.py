"""Génère N signalements factices (corridor Tanger–Tétouan) pour débloquer le Membre 1.
Usage : python -m scripts.seed_fake --n 200 [--with-demo-ivt] [--reset]"""
import argparse
import json
import os
import random
from datetime import datetime, timedelta, timezone

from app.db import Base, Ivt, Report, SessionLocal, engine, init_db
from shapely.geometry import Point, shape

from app.geo import FALLBACK_CENTERS, assign_commune, recluster
from app.services import ensure_tracking_codes

TEXTS = {
    "dechets": ["Poubelles débordantes depuis 3 jours", "Dépôt sauvage de déchets", "Bennes non vidées"],
    "voirie": ["Gros nid-de-poule dangereux", "Trottoir effondré", "Route dégradée après la pluie"],
    "eclairage": ["Lampadaire en panne", "Rue sans éclairage la nuit", "Câble électrique apparent"],
    "eau": ["Fuite d'eau sur la chaussée", "Coupure d'eau depuis hier", "Eaux usées dans la rue"],
    "littoral": ["Plastique sur la plage", "Érosion près du sentier", "Déversement suspect en mer"],
}
# Assilah volontairement sous-représentée : IVT bas, utile pour la démo
WEIGHTS = {"TNG": 0.40, "TET": 0.25, "MDQ": 0.15, "FNQ": 0.12, "ASL": 0.08}
DEMO_EXPECTED = {"TNG": 120, "TET": 80, "MDQ": 45, "FNQ": 35, "ASL": 40}


def real_communes():
    """[(code, polygone, poids)] depuis data/communes.geojson, poids ~ population."""
    path = os.getenv("COMMUNES_PATH", "data/communes.geojson")
    if not os.path.exists(path):
        return None
    field = os.getenv("COMMUNE_FIELD", "code")
    out = []
    for f in json.load(open(path, encoding="utf-8"))["features"]:
        pop = f["properties"].get("p_ensemble")
        if pop:
            out.append((str(f["properties"][field]), shape(f["geometry"]), float(pop) ** 0.8))
    return out


def random_point_in(geom):
    minx, miny, maxx, maxy = geom.bounds
    while True:
        p = Point(random.uniform(minx, maxx), random.uniform(miny, maxy))
        if geom.contains(p):
            return p.y, p.x


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--reset", action="store_true")
    ap.add_argument("--with-demo-ivt", action="store_true")
    a = ap.parse_args()
    random.seed(a.seed)
    if a.reset:
        Base.metadata.drop_all(engine)
    init_db()
    db = SessionLocal()
    codes, w = zip(*WEIGHTS.items())
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    real = real_communes()
    for _ in range(a.n):
        if real:
            _, geom, _w = random.choices(real, [x[2] for x in real])[0]
            lat, lon = random_point_in(geom)
        else:
            c = random.choices(codes, w)[0]
            lat0, lon0 = FALLBACK_CENTERS[c]
            lat, lon = lat0 + random.gauss(0, 0.012), lon0 + random.gauss(0, 0.015)
        t = random.choice(list(TEXTS))
        db.add(Report(
            id_anon=f"demo{random.randint(1, 60):04d}", type=t,
            urgency=random.choices([1, 2, 3, 4, 5], [15, 30, 30, 18, 7])[0],
            lat=lat, lon=lon, commune=assign_commune(lat, lon), text="[DÉMO] " + random.choice(TEXTS[t]),
            media_url=None, timestamp=now - timedelta(hours=random.randint(0, 24 * 14)),
        ))
    db.commit()
    ensure_tracking_codes(db)
    for r in db.query(Report).all():  # statuts variés pour la démo
        s = random.choices(["ouvert", "en_cours", "resolu"], [70, 15, 15])[0]
        r.status = s
        if s == "en_cours":
            r.assigned_to = random.choice(["tech1", "tech2"])
        if s == "resolu":
            r.resolved_at = r.timestamp + timedelta(hours=random.randint(2, 72))
    db.commit()
    for t in TEXTS:
        recluster(db, t)
    if a.with_demo_ivt and not real and db.query(Ivt).count() == 0:
        for code, exp in DEMO_EXPECTED.items():
            db.add(Ivt(commune_code=code, expected=exp, received=0,
                       internet_access=round(random.uniform(0.5, 0.9), 2), precarity=round(random.uniform(0.1, 0.5), 2)))
        db.commit()
    print(f"{a.n} signalements factices insérés.")


if __name__ == "__main__":
    main()
