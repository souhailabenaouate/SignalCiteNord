"""Jeu de données ouvert : agrégé par commune x type x mois, sans id_anon, texte, média ni coordonnées.
Les cellules < K signalements sont supprimées (protection de la vie privée).
Usage : python -m scripts.export_open_data --out open_data/signalements_agreges.csv --k 3"""
import argparse
import os

import pandas as pd

from app.db import engine


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="open_data/signalements_agreges.csv")
    ap.add_argument("--k", type=int, default=3)
    a = ap.parse_args()
    df = pd.read_sql("SELECT type, urgency, commune, timestamp FROM reports", engine, parse_dates=["timestamp"])
    df["mois"] = df["timestamp"].dt.strftime("%Y-%m")
    g = (df.groupby(["commune", "type", "mois"])
           .agg(n_signalements=("type", "size"), urgence_moyenne=("urgency", "mean")).reset_index())
    g["urgence_moyenne"] = g["urgence_moyenne"].round(2)
    g = g[g["n_signalements"] >= a.k]
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    g.to_csv(a.out, index=False, encoding="utf-8")
    print(f"{len(g)} lignes écrites dans {a.out} (seuil k={a.k}).")


if __name__ == "__main__":
    main()
