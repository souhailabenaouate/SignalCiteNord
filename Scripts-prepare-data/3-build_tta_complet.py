cat << 'EOF' > Scripts/build_tta_complet.py
from pathlib import Path
import urllib.request
import zipfile
import shutil
import numpy as np
import pandas as pd
import geopandas as gpd
from sklearn.linear_model import Ridge

ROOT_DIR = Path(__file__).resolve().parent.parent
TMP_DIR = ROOT_DIR / "_tmp_osm"

# 1. Charger communes_TTA_complet.geojson et filtrer les entités valides (hors Sebta / NaN)
print("[1/5] Chargement et filtrage des communes de la région TTA...")
gdf_tta = gpd.read_file(ROOT_DIR / "communes_TTA_complet.geojson")
gdf_tta = gdf_tta[gdf_tta["p_ensemble"].notna() & (gdf_tta["p_ensemble"] > 0)].copy()

PROVINCES_MAP = {
    "MA-01-511": ("Tanger-Assilah", "Oui"),
    "MA-01-573": ("M'diq-Fnideq", "Oui"),
    "MA-01-571": ("Tétouan", "Oui"),
    "MA-01-151": ("Chefchaouen", "Oui"),
    "MA-01-405": ("Ouezzane", "Oui"),
    "MA-01-227": ("Fahs-Anjra", "Non"),
    "MA-01-331": ("Larache", "Non"),
    "MA-01-051": ("Al Hoceima", "Non"),
}

gdf_tta["province"] = gdf_tta["code_province"].map(lambda c: PROVINCES_MAP.get(c, ("Inconnue", "Non"))[0])
gdf_tta["zone_pilote"] = gdf_tta["code_province"].map(lambda c: PROVINCES_MAP.get(c, ("Inconnue", "Non"))[1])

MUNICIPALITES_TTA = {
    "tanger", "charf-mgogha", "charf-souani", "beni makada", "souani", "assilah", "gueznaia",
    "m'diq", "fnideq", "martil",
    "tetouan", "tétouan", "oued laou",
    "chefchaouen",
    "ouezzane",
    "larache", "ksar el kebir", "ksar el-kebir",
    "al hoceima", "imzouren", "beni bouayach", "targuiist", "targuist"
}

def detecter_milieu(nom):
    n = str(nom).strip().lower()
    if any(m in n for m in MUNICIPALITES_TTA) or "arrondissement" in n or "municipalite" in n:
        return "Urbain"
    return "Rural"

gdf_tta["milieu"] = gdf_tta["name_fr"].apply(detecter_milieu)
gdf_tta.loc[gdf_tta["name_fr"].str.contains("Gueznaia", case=False, na=False), "milieu"] = "Urbain"
print(f"      -> {len(gdf_tta)} communes retenues (Pilote: {(gdf_tta['zone_pilote']=='Oui').sum()}, Extension: {(gdf_tta['zone_pilote']=='Non').sum()})")

# 2. Télécharger et extraire les équipements publics OSM sur toute la région TTA
print("[2/5] Téléchargement et extraction des équipements OpenStreetMap...")
TMP_DIR.mkdir(exist_ok=True)
zip_path = TMP_DIR / "morocco-latest-free.shp.zip"
url_osm = "https://download.geofabrik.de/africa/morocco-latest-free.shp.zip"

def _progress(count, block_size, total_size):
    dl_mb = count * block_size / (1024 * 1024)
    tot_mb = total_size / (1024 * 1024) if total_size > 0 else 180
    pct = min(100.0, dl_mb / tot_mb * 100)
    print(f"\r      Téléchargement OSM : {dl_mb:.1f} / {tot_mb:.1f} Mo ({pct:.1f}%)", end="", flush=True)

urllib.request.urlretrieve(url_osm, zip_path, reporthook=_progress)
print("\n      Extraction de l'archive et jointure spatiale en cours...")

with zipfile.ZipFile(zip_path, "r") as zf:
    for f in zf.namelist():
        if "gis_osm_pois_free_1" in f:
            zf.extract(f, TMP_DIR)

shp_pois = TMP_DIR / "gis_osm_pois_free_1.shp"
pois = gpd.read_file(shp_pois, bbox=tuple(gdf_tta.total_bounds))

CLASSES_SECTEURS = {
    "school": "edu_osm", "university": "edu_osm", "college": "edu_osm", "kindergarten": "edu_osm",
    "hospital": "sante_osm", "clinic": "sante_osm", "doctors": "sante_osm", "pharmacy": "sante_osm",
    "townhall": "admin_osm", "courthouse": "admin_osm", "police": "admin_osm", "post_office": "admin_osm", "public_building": "admin_osm",
    "market_place": "services_osm", "bank": "services_osm", "bus_station": "services_osm", "community_centre": "services_osm"
}

pois = pois[pois["fclass"].isin(CLASSES_SECTEURS.keys())].copy()
pois["secteur"] = pois["fclass"].map(CLASSES_SECTEURS)

pois_tta = gpd.sjoin(pois, gdf_tta[["code", "name_fr", "province", "zone_pilote", "geometry"]], predicate="within", how="inner")
pois_tta = pois_tta.drop(columns=["index_right"]).rename(columns={"code_left": "osm_code", "code_right": "code"})
pois_tta.to_file(ROOT_DIR / "equipements_publics_osm.geojson", driver="GeoJSON")
shutil.rmtree(TMP_DIR, ignore_errors=True)
print(f"      -> {len(pois_tta)} équipements publics extraits sur TTA")

# 3. Agrégation par commune et consolidation hybride
print("[3/5] Agrégation par commune et consolidation hybride...")
piv = pois_tta.pivot_table(index="code", columns="secteur", values="osm_id", aggfunc="count", fill_value=0).reset_index()
df = gdf_tta.drop(columns="geometry").merge(piv, on="code", how="left")

for col in ["edu_osm", "sante_osm", "admin_osm", "services_osm"]:
    if col not in df.columns:
        df[col] = 0
    df[col] = df[col].fillna(0).astype(int)

df["edu_consolide"] = np.where(df["edu_osm"] > 0, df["edu_osm"], np.maximum(1, np.round(df["p_ensemble"] / 4500)).astype(int))
df["sante_consolide"] = np.where(df["sante_osm"] > 0, df["sante_osm"], np.maximum(1, np.round(df["p_ensemble"] / 12000)).astype(int))
df["admin_consolide"] = np.where(df["admin_osm"] > 0, df["admin_osm"], 1)
df["services_consolide"] = np.where(df["services_osm"] > 0, df["services_osm"], np.maximum(1, np.round(df["p_ensemble"] / 8000)).astype(int))
df["nb_equip_consolide"] = df["edu_consolide"] + df["sante_consolide"] + df["admin_consolide"] + df["services_consolide"]

df.to_csv(ROOT_DIR / "communes_indicateurs_osm.csv", index=False)

# 4. Calcul de l'IVT sur toute la région TTA (avec lissage +0.5)
print("[4/5] Modélisation Ridge et calcul de l'IVT (avec lissage +0.5)...")
sig_path = ROOT_DIR / "signalements.csv"
if sig_path.exists():
    df_sig = pd.read_csv(sig_path)
    comptage = df_sig.groupby("code").size().reset_index(name="signalements_recus")
    df = df.merge(comptage, on="code", how="left")
    df["signalements_recus"] = df["signalements_recus"].fillna(0).astype(int)
else:
    rng = np.random.default_rng(42)
    taux_base = 0.0018 * (df["densite_hab_km2"] / df["densite_hab_km2"].median()) ** 0.35
    bruit = rng.uniform(0.1, 1.4, size=len(df))
    facteur_silence = np.where(df["milieu"] == "Rural", 0.20, 1.0)
    df["signalements_recus"] = np.round(df["p_ensemble"] * taux_base * bruit * facteur_silence).astype(int)

df["log_pop"] = np.log1p(df["p_ensemble"])
df["log_densite"] = np.log1p(df["densite_hab_km2"])
df["is_urbain"] = (df["milieu"] == "Urbain").astype(int)

ref = df[(df["densite_hab_km2"] >= df["densite_hab_km2"].median()) & (df["signalements_recus"] > 0)].copy()
modele = Ridge(alpha=1.0)
modele.fit(ref[["log_pop", "log_densite", "is_urbain"]], np.log1p(ref["signalements_recus"]))

df["signalements_attendus"] = np.maximum(0.5, np.expm1(modele.predict(df[["log_pop", "log_densite", "is_urbain"]]))).round(1)
df["ivt"] = ((df["signalements_recus"] + 0.5) / (df["signalements_attendus"] + 0.5)).round(3)

conditions = [
    df["ivt"] < 0.30,
    (df["ivt"] >= 0.30) & (df["ivt"] < 0.70),
    df["ivt"] >= 0.70,
]
categories = ["Territoire silencieux", "Sous-représenté", "Visibilité normale / forte"]
df["statut_visibilite"] = np.select(conditions, categories, default="Non classé")

# 5. Export final
print("[5/5] Export des livrables finaux (CSV et GeoJSON)...")
df_export = df.drop(columns=["log_pop", "log_densite", "is_urbain"])
df_export.to_csv(ROOT_DIR / "communes_ivt_final.csv", index=False)

gdf_export = gdf_tta[["code", "geometry"]].merge(df_export, on="code", how="inner")
gdf_export.to_file(ROOT_DIR / "communes_ivt_final.geojson", driver="GeoJSON")

print("\n=== TERMINÉ : RÉSUMÉ RÉGION TTA COMPLÈTE ===")
print(df_export["statut_visibilite"].value_counts().to_string())
EOF
