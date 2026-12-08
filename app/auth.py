"""Authentification : mot de passe oublié / réinitialisation (techniciens uniquement)."""
import hashlib
import os
import secrets
import smtplib
import sqlite3
from email.message import EmailMessage

from fastapi import APIRouter, Header, HTTPException
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from pydantic import BaseModel

router = APIRouter(prefix="/auth", tags=["auth"])

ROLE = "technician"
RESET_MAX_AGE = 3600  # 1 heure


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


def create_user(email: str, password: str):
    email = email.strip().lower()
    c = _conn()
    try:
        with c:
            c.execute(
                "INSERT OR REPLACE INTO users (email, role, password_hash) VALUES (?, ?, ?)",
                (email, ROLE, hash_password(password)),
            )
    finally:
        c.close()


def get_user(email: str):
    c = _conn()
    try:
        return c.execute(
            "SELECT * FROM users WHERE email = ? AND role = ?", (email.strip().lower(), ROLE)
        ).fetchone()
    finally:
        c.close()


def _serializer():
    return URLSafeTimedSerializer(os.getenv("SECRET_KEY", "dev-secret-a-changer"))


def make_reset_link(user) -> str:
    token = _serializer().dumps({"email": user["email"], "fp": user["password_hash"][-12:]})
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


class ForgotIn(BaseModel):
    email: str
    role: str = ROLE  # accepté pour compatibilité avec le frontend, mais seul "technician" est traité


class ResetIn(BaseModel):
    token: str
    password: str


class UserIn(BaseModel):
    email: str


@router.post("/forgot-password")
def forgot_password(body: ForgotIn):
    # Les comptes admin sont ignorés : aucun lien n'est jamais envoyé
    if body.role == ROLE:
        user = get_user(body.email)
        if user:
            try:
                send_reset_email(user["email"], make_reset_link(user))
            except Exception as e:
                print(f"[ERREUR EMAIL] {type(e).__name__}: {e}")
        else:
            print(f"[INFO] Reset demandé pour un technicien inexistant : {body.email}")
    # Même réponse dans tous les cas, par sécurité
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
    user = get_user(data.get("email", ""))
    # Le lien ne marche qu'une fois : il est lié à l'ancien mot de passe
    if not user or user["password_hash"][-12:] != data.get("fp"):
        raise HTTPException(400, "Ce lien n'est plus valide.")
    create_user(data["email"], body.password)
    return {"ok": True}


@router.post("/users")
def add_user(body: UserIn, x_admin_key: str = Header(default="")):
    """Crée un compte technicien avec un mot de passe aléatoire. Protégé par ADMIN_KEY."""
    key = os.getenv("ADMIN_KEY", "")
    if not key or not secrets.compare_digest(x_admin_key, key):
        raise HTTPException(403, "Clé admin invalide.")
    create_user(body.email, secrets.token_urlsafe(24))
    return {"ok": True, "email": body.email.strip().lower(), "role": ROLE}


class LoginIn(BaseModel):
    email: str
    password: str


@router.post("/login")
def login(body: LoginIn):
    user = get_user(body.email)
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "E-mail ou mot de passe incorrect.")
    return {"ok": True, "email": user["email"], "role": ROLE, "name": user["email"].split("@")[0]}