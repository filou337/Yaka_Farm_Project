from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="YAKA_", env_file=".env", extra="ignore")

    env: str = "development"  # "production" sur le serveur
    database_url: str = "postgresql+psycopg://yaka:yaka_dev@localhost:5434/yaka"
    # En production (HTTPS) : True. En local (http://localhost) : False.
    cookie_secure: bool = True
    session_hours: int = 12
    activation_hours: int = 72
    max_failed_logins: int = 5
    lockout_minutes: int = 15
    ip_max_attempts: int = 20  # tentatives de connexion / activation par IP…
    ip_window_minutes: int = 15  # …sur cette fenêtre glissante
    offline_days: int = 7  # durée maximale d'usage hors ligne depuis la dernière vérification en ligne
    # Code secret (Render) : une inscription qui le donne crée un administrateur principal (le premier crée aussi le projet).
    # À retirer de Render une fois Jordan et le développeur inscrits. Vide ou moins de 12 caractères : désactivé.
    admin_code: str = ""

    # Mot de passe oublié : lien envoyé par e-mail (Brevo), valable reset_minutes.
    public_url: str = "https://yaka-farm.onrender.com"  # adresse mise dans les liens des e-mails
    brevo_api_key: str = ""
    mail_from: str = ""  # expéditeur vérifié dans Brevo
    reset_minutes: int = 60

    # Dossier de l'interface construite (frontend/dist) quand l'API la sert elle-même (Render). Vide : Caddy la sert.
    static_dir: str = ""

    # Ancien dossier des justificatifs (avant leur passage dans la base) : lu une seule fois par la migration.
    attachments_dir: str = "./data/attachments"

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, url: str) -> str:
        """Accepte l'adresse telle que la donnent les hébergeurs (Neon : postgresql://…?sslmode=require)."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url


settings = Settings()
