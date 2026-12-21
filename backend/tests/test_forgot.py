from app.api import routes
from app.models import Profile
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, create_active_member, login, make_client

NEW = "nouveau-mot-de-passe"


def capture(monkeypatch):
    sent = []
    monkeypatch.setattr(routes.mail, "send", lambda to, subject, text: sent.append((to, text)))
    return sent


def token_of(text):
    return text.split("token=")[1].split()[0]


def forgot(email):
    return make_client().post("/api/auth/forgot", json={"email": email})


def test_reset_by_email_changes_password_and_logs_out(monkeypatch):
    sent = capture(monkeypatch)
    old = make_client()
    login(old, ADMIN_EMAIL, ADMIN_PASSWORD)

    r = forgot(ADMIN_EMAIL.upper())
    assert r.status_code == 202 and len(sent) == 1 and sent[0][0] == ADMIN_EMAIL
    assert "/activation#reset=1&token=" in sent[0][1]
    # L'ancien mot de passe marche tant que le lien n'est pas utilisé.
    assert login(make_client(), ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 200

    assert make_client().post("/api/auth/activate", json={"token": token_of(sent[0][1]), "password": NEW}).status_code == 204
    assert login(make_client(), ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 401
    assert login(make_client(), ADMIN_EMAIL, NEW).status_code == 200
    assert old.get("/api/auth/me").status_code == 401  # sessions coupées
    # Lien à usage unique.
    assert make_client().post("/api/auth/activate", json={"token": token_of(sent[0][1]), "password": "encore-un-autre"}).status_code == 400


def test_same_answer_and_no_mail_for_unknown_or_repeated(monkeypatch):
    sent = capture(monkeypatch)
    a, b = forgot("personne@exemple.fr"), forgot(ADMIN_EMAIL)
    assert a.status_code == b.status_code == 202 and a.json() == b.json()
    assert len(sent) == 1
    assert forgot(ADMIN_EMAIL).status_code == 202 and len(sent) == 1  # 5 minutes entre deux e-mails


def test_production_without_brevo_says_so(monkeypatch):
    from app.core.config import settings
    sent = capture(monkeypatch)
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(settings, "brevo_api_key", "")
    r = forgot(ADMIN_EMAIL)
    assert r.status_code == 202 and "pas encore configuré" in r.json()["message"] and sent == []


def test_deactivated_or_pending_account_gets_no_link(admin, monkeypatch):
    sent = capture(monkeypatch)
    awa = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    uid = awa.get("/api/auth/me").json()["user_id"]
    forgot("awa@exemple.fr")
    assert len(sent) == 1
    admin.post(f"/api/members/{uid}/deactivate")
    # Le lien envoyé avant la désactivation ne réactive pas le compte.
    assert make_client().post("/api/auth/activate", json={"token": token_of(sent[0][1]), "password": NEW}).status_code == 400
    forgot("awa@exemple.fr")
    make_client().post("/api/auth/register", json={"email": "p@exemple.fr", "display_name": "P", "password": NEW})
    forgot("p@exemple.fr")
    assert len(sent) == 1


def test_connection_logs_purged_after_12_months():
    from datetime import timedelta
    from sqlalchemy import select, update
    from app.db import SessionLocal
    from app.models import AuditEvent, UserSession
    from app.services import accounts
    login(make_client(), ADMIN_EMAIL, ADMIN_PASSWORD)
    with SessionLocal() as db:
        old = accounts._now() - timedelta(days=400)
        db.execute(update(AuditEvent).values(created_at=old))
        db.execute(update(UserSession).values(expires_at=old))
        db.commit()
    login(make_client(), ADMIN_EMAIL, ADMIN_PASSWORD)
    with SessionLocal() as db:
        actions = db.scalars(select(AuditEvent.action)).all()
        assert actions.count("login.succeeded") == 1  # seule la connexion du jour reste
        assert "user.activated" in actions  # le reste du journal d'audit est gardé (10 ans)
        assert len(db.scalars(select(UserSession)).all()) == 1
