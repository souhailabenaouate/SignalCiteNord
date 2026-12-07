import os
import numpy as np
import pandas as pd
import geopandas as gpd
from sklearn.linear_model import Ridge

# 1. Charger le dataset maître des 70 communes pilotes et les géométries
df = pd.read_csv("communes_indicateurs_osm.csv")
gdf = gpd.read_file("communes_zone_pilote.geojson")[["code", "geometry"]]

# Vérifier/garantir que Gueznaia est bien classée Urbain
df.loc[df["name_fr"].str.contains("Gueznaia", case=False, na=False), "milieu"] = "Urbain"
df.to_csv("communes_indicateurs_osm.csv", index=False)

# 2. Charger les signalements réels (si disponibles) ou simuler un jeu de test réaliste
if os.path.exists("signalements.csv"):
    df_sig = pd.read_csv("signalements.csv")
    comptage_sig = df_sig.groupby("code").size().reset_index(name="signalements_recus")
    df = df.merge(comptage_sig, on="code", how="left")
    df["signalements_recus"] = df["signalements_recus"].fillna(0).astype(int)
    print("Source : signalements réels chargés depuis signalements.csv")
else:
    rng = np.random.default_rng(42)
    taux_base = 0.0018 * (df["densite_hab_km2"] / df["densite_hab_km2"].median()) ** 0.35
    bruit = rng.uniform(0.1, 1.4, size=len(df))
    facteur_silence = np.where(df["milieu"] == "Rural", 0.20, 1.0)
    df["signalements_recus"] = np.round(df["p_ensemble"] * taux_base * bruit * facteur_silence).astype(int)
    print("Source : jeu de signalements simulé (prêt à être remplacé par signalements.csv)")

# 3. Modéliser les "Signalements attendus" (calibré sur les communes de référence actives)
df["log_pop"] = np.log1p(df["p_ensemble"])
df["log_densite"] = np.log1p(df["densite_hab_km2"])
df["is_urbain"] = (df["milieu"] == "Urbain").astype(int)

ref = df[(df["densite_hab_km2"] >= df["densite_hab_km2"].median()) & (df["signalements_recus"] > 0)].copy()

features = ["log_pop", "log_densite", "is_urbain"]
modele = Ridge(alpha=1.0)
modele.fit(ref[features], np.log1p(ref["signalements_recus"]))

df["signalements_attendus"] = np.maximum(1.0, np.expm1(modele.predict(df[features]))).round(1)

# 4. Calculer l'Indice de Visibilité Territoriale (IVT) et classer les communes
df["ivt"] = (df["signalements_recus"] / df["signalements_attendus"]).round(3)

conditions = [
    df["ivt"] < 0.30,
    (df["ivt"] >= 0.30) & (df["ivt"] < 0.70),
    df["ivt"] >= 0.70,
]
categories = ["Territoire silencieux", "Sous-représenté", "Visibilité normale / forte"]
df["statut_visibilite"] = np.select(conditions, categories, default="Non classé")

# 5. Sauvegarder les fichiers finaux (CSV + GeoJSON pour la carte interactive)
df_export = df.drop(columns=["log_pop", "log_densite", "is_urbain"])
df_export.to_csv("communes_ivt_final.csv", index=False)

gdf_export = gdf.merge(df_export, on="code", how="inner")
gdf_export.to_file("communes_ivt_final.geojson", driver="GeoJSON")

print("\n--- Répartition des 70 communes par statut IVT ---")
print(df_export["statut_visibilite"].value_counts())

print("\n--- Vérification Gueznaia & Jbel Lahbib ---")
cols_check = ["name_fr", "milieu", "p_ensemble", "signalements_recus", "signalements_attendus", "ivt", "statut_visibilite"]
print(df_export[df_export["name_fr"].str.contains("Gueznaia|Lahbib", case=False, na=False)][cols_check].to_string(index=False))

print("\n--- Top 10 des territoires silencieux prioritaires ---")
print(df_export.sort_values(by=["ivt", "p_ensemble"], ascending=[True, False])[cols_check].head(10).to_string(index=False))
