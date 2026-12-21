"""Envoi d'e-mails par l'API HTTPS de Brevo (pas de SMTP : l'offre gratuite de Render bloque ses ports)."""

import json
import logging
import urllib.request

from app.core.config import settings

log = logging.getLogger("yaka.mail")


def configured() -> bool:
    return bool(settings.brevo_api_key and settings.mail_from)


def send(to: str, subject: str, text: str) -> None:
    """Envoie un e-mail texte. Sans clé configurée : rien n'est envoyé (en développement, le texte va dans le journal)."""
    if not configured():
        if settings.env != "production":
            log.warning("E-mail non envoyé (pas de clé Brevo) à %s : %s\n%s", to, subject, text)
        else:
            log.error("E-mail non envoyé : YAKA_BREVO_API_KEY ou YAKA_MAIL_FROM manquant")
        return
    body = json.dumps({
        "sender": {"name": "Yaka Farm", "email": settings.mail_from},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": text,
    }).encode()
    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email", data=body, method="POST",
        headers={"api-key": settings.brevo_api_key, "content-type": "application/json", "accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            resp.read()
    except Exception as exc:  # l'appelant a déjà répondu : on journalise sans l'adresse ni le contenu
        log.error("Échec de l'envoi d'un e-mail par Brevo : %s", type(exc).__name__)
