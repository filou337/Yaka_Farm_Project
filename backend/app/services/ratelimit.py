"""Limitation des tentatives par adresse IP, stockée en base : elle vaut pour tous les processus de l'API.

Complète le verrouillage par compte (5 échecs) : empêche d'essayer des mots de passe sur
tous les comptes à la suite, ou de deviner des liens d'activation.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import AuthAttempt


class RateLimited(Exception):
    pass


def hit(db: Session, ip: str, kind: str) -> None:
    """Enregistre une tentative ; lève RateLimited au-delà de la limite sur la fenêtre glissante."""
    now = datetime.now(UTC)
    window = now - timedelta(minutes=settings.ip_window_minutes)
    count = db.scalar(
        select(func.count()).select_from(AuthAttempt)
        .where(AuthAttempt.ip == ip, AuthAttempt.kind == kind, AuthAttempt.created_at > window)
    )
    if count >= settings.ip_max_attempts:
        raise RateLimited
    db.add(AuthAttempt(ip=ip[:64], kind=kind, created_at=now))
    # Ménage : on ne garde pas d'adresses IP plus d'une journée (minimisation des données).
    db.execute(delete(AuthAttempt).where(AuthAttempt.created_at < now - timedelta(days=1)))
