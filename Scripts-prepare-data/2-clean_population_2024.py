import pandas as pd

# 1. Charger le fichier source (gère automatiquement Excel ou CSV)
try:
    df = pd.read_excel("indicateur_population.csv.xls")
except Exception:
    df = pd.read_csv("indicateur_population.csv.xls", sep=None, engine="python")

# 2. Nettoyer les noms de colonnes et ne garder que 'Zone géographique' et '2024'
df.columns = [str(c).strip() for c in df.columns]
df_2024 = df[["Zone géographique", "2024"]].copy()
df_2024.rename(columns={"Zone géographique": "zone_geographique", "2024": "population_2024"}, inplace=True)

# 3. Convertir proprement en entier et supprimer les lignes vides
df_2024["population_2024"] = pd.to_numeric(df_2024["population_2024"], errors="coerce")
df_2024 = df_2024.dropna(subset=["population_2024"]).copy()
df_2024["population_2024"] = df_2024["population_2024"].astype(int)

# 4. Exporter en vrai CSV propre et optimisé (et supprimer l'ancien .csv.xls hybride)
df_2024.to_csv("population_2024_clean.csv", index=False)

print(f"Fichier propre généré : {len(df_2024)} lignes conservées dans population_2024_clean.csv")
print(df_2024.head(10).to_string(index=False))
