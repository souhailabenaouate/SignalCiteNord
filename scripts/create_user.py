"""Usage : python -m scripts.create_user EMAIL MOT_DE_PASSE
Exemple : python -m scripts.create_user wsekkari@gmail.com MonMotDePasse123
Crée un compte technicien."""
import sys

from dotenv import load_dotenv

load_dotenv()

from app.auth import create_user

if len(sys.argv) != 3:
    print(__doc__)
    sys.exit(1)

create_user(sys.argv[1], sys.argv[2])
print(f"Compte technicien créé : {sys.argv[1]}")