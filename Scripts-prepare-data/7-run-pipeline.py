import subprocess
import sys

scripts = [
    "scripts/build_tta_base.py",
    "scripts/clean_population_2024.py",
    "scripts/build_tta_complet.py",
    "scripts/compute_ivt.py",
    "scripts/extract_hcp_precarity.py",
    "scripts/build_ivt_officielle.py",
]

for script in scripts:
    print(f"\n>>> Exécution de {script}...")
    subprocess.run([sys.executable, script], check=True)

print("\nPipeline complet exécuté avec succès.")
