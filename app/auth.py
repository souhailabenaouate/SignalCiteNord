"""Authentification : login / inscription citoyen, tokens, mot de passe oublié (techniciens et citoyens)."""
import hashlib
import os
import secrets
import smtplib
import sqlite3
from email.message import EmailMessage
from typing import Optional

from fastapi import APIRouter, Header, HTTPException
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from pydantic import BaseModel

router = APIRouter(prefix="/auth", tags=["auth"])

ROLE = "technician"
CITIZEN = "citizen"
RESET_ROLES = (ROLE, CITIZEN)   # rôles autorisés à réinitialiser leur mot de passe
RESET_MAX_AGE = 3600  # 1 heure
TOKEN_MAX_AGE = 30 * 24 * 3600  # 30 jours


# ---------------------------------------------------------------- base de données
def _conn():
    conn = sqlite3.connect(os.getenv("DB_PATH", "signalcite.db"))
    conn.row_factory = sqlite3.Row
    conn.execute(
        """CREATE TABLE IF NOT EXISTS users (
            email TEXT NOT NULL,
            role TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            PRIMARY KEY (email, role)
        )"""
    )
    # Migration automatique : ajoute la colonne "name" si elle n'existe pas encore
    cols = [r["name"] for r in conn.execute("PRAGMA table_info(users)")]
    if "name" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN name TEXT")
    return conn


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 200_000).hex()
    return f"{salt}${h}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, h = stored.split("$")
    except ValueError:
        return False
    test = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 200_000).hex()
    return secrets.compare_digest(test, h)


def create_user(email: str, password: str, role: str = ROLE, name: Optional[str] = None):
    """Crée ou met à jour un compte. Si name est None, le nom existant est conservé."""
    email = email.strip().lower()
    c = _conn()
    try:
        with c:
            c.execute(
                """INSERT INTO users (email, role, password_hash, name) VALUES (?, ?, ?, ?)
                   ON CONFLICT(email, role) DO UPDATE SET
                       password_hash = excluded.password_hash,
                       name = COALESCE(excluded.name, users.name)""",
                (email, role, hash_password(password), name),
            )
    finally:
        c.close()


def get_user(email: str, role: str = ROLE):
    c = _conn()
    try:
        return c.execute(
            "SELECT * FROM users WHERE email = ? AND role = ?", (email.strip().lower(), role)
        ).fetchone()
    finally:
        c.close()


# ---------------------------------------------------------------- tokens
def _serializer():
    return URLSafeTimedSerializer(os.getenv("SECRET_KEY", "dev-secret-a-changer"))


def make_token(email: str, role: str) -> str:
    # salt="access" : un lien de reset (autre salt) ne peut jamais servir de token d'accès
    return _serializer().dumps({"email": email, "role": role}, salt="access")


def citizen_from_header(authorization: str = Header(default="")) -> Optional[str]:
    """Dépendance FastAPI : email du citoyen connecté, ou None (envoi anonyme)."""
    if not authorization.startswith("Bearer "):
        return None
    try:
        d = _serializer().loads(authorization[7:], salt="access", max_age=TOKEN_MAX_AGE)
    except BadSignature:  # inclut SignatureExpired
        return None
    return d["email"] if d.get("role") == CITIZEN else None


# ---------------------------------------------------------------- reset mot de passe
def make_reset_link(user, role: str = ROLE) -> str:
    # Le rôle est signé dans le lien : impossible de réinitialiser un autre type de compte
    token = _serializer().dumps(
        {"email": user["email"], "role": role, "fp": user["password_hash"][-12:]}
    )
    base = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    return f"{base}/reset?token={token}"


def send_reset_email(to: str, link: str):
    """Envoie le lien. Sans SMTP configuré, l'affiche dans la console (mode dev)."""
    if not os.getenv("SMTP_HOST"):
        print(f"\n[DEV] Lien de reset pour {to} :\n{link}\n")
        return
    msg = EmailMessage()
    msg["Subject"] = "Réinitialisation du mot de passe - SignalCité"
    msg["From"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER")
    msg["To"] = to
    msg.set_content(
        "Bonjour,\n\nCliquez sur ce lien pour réinitialiser votre mot de passe "
        f"(valable 1 heure) :\n{link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message."
    )
    with smtplib.SMTP(os.getenv("SMTP_HOST"), int(os.getenv("SMTP_PORT", "587")), timeout=15) as s:
        s.starttls()
        s.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD"))
        s.send_message(msg)


# ---------------------------------------------------------------- modèles
class ForgotIn(BaseModel):
    email: str
    role: str = ROLE  # "technician" ou "citizen"


class ResetIn(BaseModel):
    token: str
    password: str


class UserIn(BaseModel):
    email: str


class LoginIn(BaseModel):
    email: str
    password: str
    role: str = ROLE  # "technician" ou "citizen"


class RegisterIn(BaseModel):
    name: str
    email: str
    password: str


# ---------------------------------------------------------------- routes
@router.post("/forgot-password")
def forgot_password(body: ForgotIn):
    # Les comptes admin sont ignorés : aucun lien n'est envoyé
    if body.role in RESET_ROLES:
        user = get_user(body.email, body.role)
        if user:
            try:
                send_reset_email(user["email"], make_reset_link(user, body.role))
            except Exception as e:
                print(f"[ERREUR EMAIL] {type(e).__name__}: {e}")
        else:
            print(f"[INFO] Reset demandé pour un compte {body.role} inexistant : {body.email}")
    # Même réponse dans tous les cas, par sécurité (ne révèle pas si l'e-mail existe)
    return {"ok": True}


@router.post("/reset-password")
def reset_password(body: ResetIn):
    if len(body.password) < 8:
        raise HTTPException(400, "Le mot de passe doit contenir au moins 8 caractères.")
    try:
        data = _serializer().loads(body.token, max_age=RESET_MAX_AGE)
    except SignatureExpired:
        raise HTTPException(400, "Ce lien a expiré. Refais une demande.")
    except BadSignature:
        raise HTTPException(400, "Lien invalide.")
    role = data.get("role", ROLE)  # anciens liens (sans rôle) = technicien
    if role not in RESET_ROLES:
        raise HTTPException(400, "Lien invalide.")
    user = get_user(data.get("email", ""), role)
    # Le lien ne marche qu'une fois : il est lié à l'ancien mot de passe
    if not user or user["password_hash"][-12:] != data.get("fp"):
        raise HTTPException(400, "Ce lien n'est plus valide.")
    create_user(data["email"], body.password, role)
    return {"ok": True}


@router.post("/users")
def add_user(body: UserIn, x_admin_key: str = Header(default="")):
    """Crée un compte technicien avec un mot de passe aléatoire. Protégé par ADMIN_KEY."""
    key = os.getenv("ADMIN_KEY", "")
    if not key or not secrets.compare_digest(x_admin_key, key):
        raise HTTPException(403, "Clé admin invalide.")
    create_user(body.email, secrets.token_urlsafe(24))
    return {"ok": True, "email": body.email.strip().lower(), "role": ROLE}


@router.post("/login")
def login(body: LoginIn):
    if body.role not in (ROLE, CITIZEN):
        raise HTTPException(401, "E-mail ou mot de passe incorrect.")
    user = get_user(body.email, body.role)
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "E-mail ou mot de passe incorrect.")
    return {
        "ok": True,
        "email": user["email"],
        "role": body.role,
        "name": user["name"] or user["email"].split("@")[0],
        "token": make_token(user["email"], body.role),
    }


@router.post("/register")
def register(body: RegisterIn):
    """Inscription publique : le rôle est TOUJOURS citizen, imposé côté serveur."""
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(400, "E-mail invalide.")
    if len(body.password) < 8:
        raise HTTPException(400, "Le mot de passe doit contenir au moins 8 caractères.")
    if get_user(email, CITIZEN):
        raise HTTPException(409, "Un compte existe déjà avec cet e-mail.")
    name = body.name.strip()[:60] or email.split("@")[0]
    create_user(email, body.password, CITIZEN, name)
    return {
        "ok": True,
        "email": email,
        "role": CITIZEN,
        "name": name,
        "token": make_token(email, CITIZEN),
    }