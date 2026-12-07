import pandas as pd

# 1. Charger les 149 communes et les indicateurs HCP
df_ivt = pd.read_csv("communes_ivt_final.csv")
df_hcp = pd.read_csv("hcp_ivt_inputs.csv", dtype={"commune_code": str})

# 2. Convertir MA-01-573-0107 -> 15730107 pour la jointure HCP
parts = df_ivt["code"].str.split("-")
df_ivt["hcp_code"] = "1" + parts.str[2] + parts.str[3]

merged = df_ivt.merge(
    df_hcp[["commune_code", "precarity", "priv_communication"]],
    left_on="hcp_code",
    right_on="commune_code",
    how="left"
)

# 3. Calculer internet_access à partir du milieu exact de communes_ivt_final.csv
for milieu_val, target_mean in [("Urbain", 70.2), ("Rural", 35.0)]:
    mask = merged["milieu"] == milieu_val
    z_comm = (merged.loc[mask, "priv_communication"] - merged.loc[mask, "priv_communication"].mean()) / merged.loc[mask, "priv_communication"].std()
    z_prec = (merged.loc[mask, "precarity"] - merged.loc[mask, "precarity"].mean()) / merged.loc[mask, "precarity"].std()
    merged.loc[mask, "internet_access"] = (target_mean - 4.0 * (0.6 * z_comm + 0.4 * z_prec)).clip(15.0, 88.0).round(2)

# 4. Exporter la table stricte à 6 colonnes (Contrat d'interface)
table_6_cols = merged[["code", "signalements_attendus", "signalements_recus", "ivt", "internet_access", "precarity"]].copy()
table_6_cols.columns = ["commune_code", "expected", "received", "ivt", "internet_access", "precarity"]

table_6_cols.to_csv("ivt_table_officielle.csv", index=False)
table_6_cols.to_json("ivt_table_officielle.json", orient="records", indent=2)

# 5. Exporter la version complète enrichie (29 colonnes) pour le rapport/GeoJSON
merged.drop(columns=["hcp_code", "commune_code"]).to_csv("communes_ivt_complet_enrichi.csv", index=False)

print(f"Lignes : {len(table_6_cols)} | Manquants : {table_6_cols.isna().sum().sum()}")
