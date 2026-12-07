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


@lru_cache(maxsize=1)
def commune_names():
    """code -> nom français (depuis le GeoJSON), pour l'affichage côté frontend."""
    path = os.getenv("COMMUNES_PATH", "data/communes.geojson")
    if not os.path.exists(path):
        return {}
    field = os.getenv("COMMUNE_FIELD", "code")
    with open(path, encoding="utf-8") as f:
        gj = json.load(f)
    return {str(x["properties"].get(field)): x["properties"].get("name_fr") for x in gj["features"]}


import re
import unicodedata

ALIASES = {"tanger": "medina", "tangier": "medina", "tetouan": "tetouan"}  # nom courant -> commune
FALLBACK_ALIASES = {"tanger": "TNG", "tangier": "TNG", "assilah": "ASL", "mdiq": "MDQ", "fnideq": "FNQ", "tetouan": "TET"}


def _norm(s: str) -> str:
    s = "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")
    s = s.replace("'", "").replace("\u2019", "")
    return re.sub(r"[^\w ]", " ", s)


def find_commune_in_text(text: str):
    """Cherche un nom de commune dans une phrase. Retourne (lat, lon, nom) ou None."""
    t = f" {_norm(text)} "
    names = commune_names()
    if names:
        by_norm = {_norm(n or "").strip(): c for c, n in names.items() if n}
        hits = [k for k in by_norm if len(k) >= 4 and f" {k} " in t]
        if not hits:
            hits = [ALIASES[a] for a in ALIASES if f" {a} " in t and ALIASES[a] in by_norm]
        if not hits:
            return None
        k = max(hits, key=len)
        code = by_norm[k]
        for c, geom in _load_communes() or []:
            if c == code:
                p = geom.representative_point()
                return p.y, p.x, names[code]
        return None
    for a, code in FALLBACK_ALIASES.items():
        if f" {a} " in t:
            lat, lon = FALLBACK_CENTERS[code]
            return lat, lon, a.capitalize()
    return None
