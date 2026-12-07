"""Géomatique : attribution de la commune + regroupement des doublons (DBSCAN)."""
import json
import os
from functools import lru_cache

import numpy as np

EARTH_R = 6_371_000.0

# Communes provisoires (centres approximatifs) utilisées tant que le GeoJSON officiel n'est pas fourni.
FALLBACK_CENTERS = {
    "TNG": (35.7595, -5.8340),   # Tanger
    "ASL": (35.4650, -6.0344),   # Assilah
    "MDQ": (35.6850, -5.3250),   # M'diq
    "FNQ": (35.8483, -5.3570),   # Fnideq
    "TET": (35.5785, -5.3684),   # Tétouan
}


@lru_cache(maxsize=1)
def _load_communes():
    path = os.getenv("COMMUNES_PATH", "data/communes.geojson")
    if not os.path.exists(path):
        return None
    from shapely.geometry import shape
    field = os.getenv("COMMUNE_FIELD", "code")
    with open(path, encoding="utf-8") as f:
        gj = json.load(f)
    out = []
    for feat in gj["features"]:
        code = feat["properties"].get(field)
        if code is not None:
            out.append((str(code), shape(feat["geometry"])))
    return out


def assign_commune(lat: float, lon: float):
    """Retourne le code commune. GeoJSON officiel si présent, sinon centre provisoire le plus proche."""
    communes = _load_communes()
    if communes:
        from shapely.geometry import Point
        p = Point(lon, lat)
        for code, geom in communes:
            if geom.contains(p):
                return code
        return None  # hors corridor
    return min(FALLBACK_CENTERS, key=lambda c: (FALLBACK_CENTERS[c][0] - lat) ** 2 + (FALLBACK_CENTERS[c][1] - lon) ** 2)


def cluster_labels(coords_deg, eps_m=None, min_samples=2):
    """DBSCAN avec distance haversine. coords_deg = [[lat, lon], ...]. Retourne un label par point (-1 = isolé)."""
    from sklearn.cluster import DBSCAN
    eps_m = eps_m or float(os.getenv("DBSCAN_EPS_M", "75"))
    if len(coords_deg) == 0:
        return np.array([], dtype=int)
    X = np.radians(np.asarray(coords_deg, dtype=float))
    return DBSCAN(eps=eps_m / EARTH_R, min_samples=min_samples, metric="haversine", algorithm="ball_tree").fit(X).labels_


def recluster(db, type_: str):
    """Recalcule cluster_id pour un type donné (un doublon = même type, proche dans l'espace)."""
    from .db import Report
    rows = db.query(Report).filter(Report.type == type_).all()
    labels = cluster_labels([[r.lat, r.lon] for r in rows])
    for r, lab in zip(rows, labels):
        r.cluster_id = None if lab == -1 else f"{type_}-{int(lab)}"
    db.commit()
