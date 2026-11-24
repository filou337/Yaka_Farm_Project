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

    # Justificatifs : dossier privé hors du site web (volume Docker en production), jamais servi directement.
    attachments_dir: str = "./data/attachments"


settings = Settings()
