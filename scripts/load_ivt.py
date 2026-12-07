"""Charge la table ivt livrée par le Membre 3 (CSV ou Parquet).
Colonnes attendues : commune_code, expected, internet_access, precarity (received/ivt optionnels).
Usage : python -m scripts.load_ivt chemin/ivt.csv"""
import sys

import pandas as pd

from app.db import Ivt, SessionLocal, init_db


def _f(v):
    return None if pd.isna(v) else float(v)


def main(path):
    df = pd.read_parquet(path) if path.endswith(".parquet") else pd.read_csv(path, dtype={"commune_code": str})
    missing = {"commune_code", "expected"} - set(df.columns)
    if missing:
        sys.exit(f"Colonnes manquantes : {missing}")
    init_db()
    db = SessionLocal()
    for _, r in df.iterrows():
        db.merge(Ivt(
            commune_code=str(r["commune_code"]), expected=float(r["expected"]),
            received=int(r.get("received", 0) or 0), ivt=_f(r.get("ivt")),
            internet_access=_f(r.get("internet_access")), precarity=_f(r.get("precarity")),
        ))
    db.commit()
    print(f"{len(df)} communes chargées.")


if __name__ == "__main__":
    main(sys.argv[1])
