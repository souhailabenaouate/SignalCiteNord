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
