"""Usage : python -m scripts.import_users users.csv
Le CSV n'a qu'une colonne : email (un technicien par ligne).
Crée chaque compte et envoie à chacun un lien pour choisir son mot de passe."""
import csv
import secrets
import sys

from dotenv import load_dotenv

load_dotenv()

from app.auth import create_user, get_user, make_reset_link, send_reset_email

if len(sys.argv) != 2:
    print(__doc__)
    sys.exit(1)

with open(sys.argv[1], newline="", encoding="utf-8") as f:
    for row in csv.DictReader(f):
        email = (row.get("email") or "").strip().lower()
        if not email:
            continue
        if not get_user(email):
            create_user(email, secrets.token_urlsafe(24))
        try:
            send_reset_email(email, make_reset_link(get_user(email)))
            print(f"OK : {email}")
        except Exception as e:
            print(f"ERREUR : {email} -> {type(e).__name__}: {e}")