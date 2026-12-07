# SignalCité Nord - Frontend (React + Vite)

    npm install
    npm run dev      # then open http://localhost:5173

Spaces
- /            landing page
- /login       admin and technician sign in / sign up / forgot password
- /app/...     citizen space (no login): home, new report, my reports, map, help and complaints
- /admin/...   admin: dashboard, alerts (assign), map, team (approve technicians), analytics, settings, WhatsApp
- /tech/...    technician: my day, my tasks (start, finish with a note), map

Demo accounts
- admin@signalcite.ma / admin123      technician: tech@signalcite.ma / tech123
- New admins sign up with the access code SCN-ADMIN-2026 (active immediately, no other admin needed).
- New technicians sign up and wait for an admin to approve them (Admin > Team). Pending demo request: yassine@signalcite.ma / tech123.

Connect your backend (see cahier des charges)
- src/store.jsx: replace `seed`, `USERS0`, `addAlert`, `assign`, `login`, `signup` with the API (GET/POST /reports, auth endpoints).
- src/Citizen.jsx: real WhatsApp number (const WA) and POST /feedback in CitizenHelp.
- src/Login.jsx: TODO markers for register and forgot password.
- Urgency is a placeholder rule until the AI model is connected. Time limits before technician alerts: SLA in src/store.jsx (editable in Admin > Settings).

# SignalCité Nord – Backend (Membre 4)

API FastAPI + base SQLite + DBSCAN + attribution de commune + export open data.

## Démarrage rapide (5 commandes)
```bash
python -m venv .venv && source .venv/bin/activate     # Windows : .venv\Scripts\activate
pip install -r requirements.txt
python -m scripts.seed_fake --n 200 --with-demo-ivt   # 200 signalements factices pour le Membre 1
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
# Documentation interactive : http://localhost:8000/docs
```
Tests : `python -m pytest -q`

## Contrat d'interface (à valider avec l'équipe)
- `type` ∈ `dechets | voirie | eclairage | eau | littoral` (sans accents ; le frontend affiche les libellés)
- `urgency` : entier 1 (faible) à 5 (critique)
- `commune` (table reports) = `commune_code`, même clé que la table `ivt`
- `POST /reports` (appelé par le bot) :
```json
{"type":"eau","urgency":4,"lat":35.5785,"lon":-5.3684,"text":"fuite d'eau","media_url":"https://...","phone":"+2126..."}
```
  `phone` est haché (HMAC-SHA256 + sel) puis jeté ; ou bien le bot envoie directement `id_anon`.
- `GET /reports?type=&urgency_min=&commune=` · `GET /priorities` · `GET /ivt` · `GET /health`
- `GET /ivt` recompte `received` en direct depuis `reports` et calcule `ivt = received / expected`.

## Brancher les vraies données
1. **Communes officielles** : mettre le GeoJSON dans `data/communes.geojson`, définir `COMMUNE_FIELD` (nom de la propriété contenant le code commune HCP). Sans fichier, 5 communes provisoires (TNG, ASL, MDQ, FNQ, TET) sont utilisées.
2. **Table IVT du Membre 3** : `python -m scripts.load_ivt ivt.csv` (colonnes : commune_code, expected, internet_access, precarity).
3. **Repartir de zéro avant la démo** : `python -m scripts.seed_fake --reset --n 0` ou supprimer `signalcite.db`.
4. **Jeu de données ouvert** : `python -m scripts.export_open_data --k 3` (agrégé commune × type × mois, cellules < 3 supprimées, aucune coordonnée ni texte).

## Variables d'environnement
Voir `.env.example` (`ANON_SALT` à changer et à ne jamais publier).

## Éthique
Aucun numéro ni nom stocké. Flou des visages/plaques fait côté bot (Membre 2) avant `media_url`.
