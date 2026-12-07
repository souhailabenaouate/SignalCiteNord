import pandas as pd

fichier = "la_base_de_donnees_de_la_cartographie_de_la_pauvrete_multidimensionnelle,_paysage_territorial_et_dynamique,_mai_2025.xls"
df = pd.read_excel(fichier, sheet_name="Ensemble", skiprows=5)

df_clean = df.iloc[:, [0, 1, 2, 3, 4, 5, 7, 17]].copy()
df_clean.columns = [
    "libelle", "commune_code", "niveau", "annee",
    "mpi", "taux_pauvrete", "taux_vulnerabilite", "priv_communication"
]

idx_tta = df_clean[df_clean["libelle"] == "Région de Tanger-Tétouan-Al Hoceima"].index[0]
idx_oriental = df_clean[df_clean["libelle"] == "Région de l'Oriental"].index[0]
tta_2024 = df_clean.iloc[idx_tta:idx_oriental].query("annee == 2024").copy()

communes_tta = tta_2024[tta_2024["niveau"].isin(["commune", "préfecture d'arrondissement"])].copy()
communes_tta["commune_code"] = communes_tta["commune_code"].astype(int).astype(str)
communes_tta["precarity"] = (communes_tta["taux_pauvrete"] + communes_tta["taux_vulnerabilite"]).round(2)

communes_tta[["commune_code", "libelle", "niveau", "taux_pauvrete", "taux_vulnerabilite", "precarity", "priv_communication"]].to_csv(
    "hcp_ivt_inputs.csv", index=False
)
print(f"Exporté : {len(communes_tta)} lignes.")
