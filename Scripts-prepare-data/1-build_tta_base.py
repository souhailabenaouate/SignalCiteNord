import geopandas as gpd

# 1. Charger le GeoJSON complet
gdf = gpd.read_file("communes-maroc.geojson")

# 2. Filtrer toute la région Tanger-Tétouan-Al Hoceima (code commençant par MA-01-)
gdf_tta = gdf[gdf["code"].str.startswith("MA-01-", na=False)].copy()

# 3. Extraire le code province et calculer la superficie en km² + densité de population
gdf_tta["code_province"] = gdf_tta["code"].str.slice(0, 9)
gdf_tta["superficie_km2"] = gdf_tta["superficie_m2"] / 1_000_000
gdf_tta["densite_hab_km2"] = gdf_tta["p_ensemble"] / gdf_tta["superficie_km2"]

# 4. Filtrer uniquement sur les 5 provinces de ta zone pilote (si tu veux exclure Larache et Al Hoceima)
provinces_pilotes = [
    "MA-01-511",  # Tanger-Assilah
    "MA-01-573",  # M'diq-Fnideq
    "MA-01-571",  # Tétouan
    "MA-01-151",  # Chefchaouen
    "MA-01-481",  # Ouezzane
]
gdf_pilote = gdf_tta[gdf_tta["code_province"].isin(provinces_pilotes)].copy()

# 5. Vérifier le CRS (WGS84) et sauvegarder les deux versions légères
gdf_tta = gdf_tta.to_crs("EPSG:4326")
gdf_pilote = gdf_pilote.to_crs("EPSG:4326")

gdf_tta.to_file("communes_TTA_complet.geojson", driver="GeoJSON")
gdf_pilote.to_file("communes_zone_pilote.geojson", driver="GeoJSON")

print(f"Région TTA complète : {len(gdf_tta)} communes sauvegardées.")
print(f"Zone pilote (5 provinces) : {len(gdf_pilote)} communes sauvegardées.")
print("\nAperçu par province pilote :")
print(gdf_pilote.groupby("code_province")["p_ensemble"].agg(["count", "sum"]))
