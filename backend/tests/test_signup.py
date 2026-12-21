from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import AuditEvent, Participant, Profile, User
from app.services import accounts
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, create_active_member, login, make_client

PASSWORD = "mon-mot-de-passe"


def register(email="awa@exemple.fr", name="Awa", password=PASSWORD):
    return make_client().post("/api/auth/register", json={"email": email, "display_name": name, "password": password})


def pending_id(admin, email="awa@exemple.fr"):
    return next(m for m in admin.get("/api/members").json() if m["email"] == email)["user_id"]


def test_signup_waits_for_approval_then_member_sees_only_own_data(admin):
    assert register().status_code == 202
    row = next(m for m in admin.get("/api/members").json() if m["email"] == "awa@exemple.fr")
    assert row["pending"] is True and row["active"] is False and row["profile"] == "MEMBER"

    c = make_client()
    r = login(c, "awa@exemple.fr", PASSWORD)
    assert r.status_code == 403 and r.json()["detail"]["code"] == "pending"

    r = admin.post(f"/api/members/{row['user_id']}/approve", json={})
    assert r.status_code == 200 and r.json()["active"] is True and r.json()["pending"] is False
    assert login(c, "awa@exemple.fr", PASSWORD).status_code == 200
    assert c.get("/api/auth/me").json()["permissions"] == ["FINANCE:READ:SELF"]
    assert c.get("/api/members").status_code == 403


def test_signup_never_reveals_existing_email(admin):
    first, again, admin_mail = register(), register(), register(email=ADMIN_EMAIL)
    assert first.status_code == again.status_code == admin_mail.status_code == 202
    assert first.json() == again.json() == admin_mail.json()
    # le compte existant n'est pas touché : le mot de passe de Jordan marche toujours
    assert login(make_client(), ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 200


def test_signup_profile_is_forced_and_weak_password_refused():
    r = make_client().post("/api/auth/register", json={"email": "x@exemple.fr", "display_name": "X", "password": PASSWORD, "profile": "ADMIN"})
    assert r.status_code == 202
    with SessionLocal() as db:
        assert accounts.membership_for(db, db.scalar(select(User.id).where(User.email == "x@exemple.fr"))).profile == Profile.MEMBER
    assert register(email="y@exemple.fr", password="court").status_code == 400


def test_approve_with_profile_and_admin_rules(admin):
    register()
    uid = pending_id(admin)
    assert admin.post(f"/api/members/{uid}/approve", json={"profile": "PRINCIPAL_ADMIN"}).status_code == 403
    r = admin.post(f"/api/members/{uid}/approve", json={"profile": "ACCOUNTANT"})
    assert r.status_code == 200 and r.json()["profile"] == "ACCOUNTANT"
    assert admin.post(f"/api/members/{uid}/approve", json={}).status_code == 409  # déjà acceptée


def test_member_cannot_approve(admin):
    member = create_active_member(admin, "bob@exemple.fr", Profile.MEMBER)
    register()
    uid = pending_id(admin)
    assert member.post(f"/api/members/{uid}/approve", json={}).status_code == 403
    assert member.post(f"/api/members/{uid}/reject").status_code == 403


def test_pending_request_only_handled_by_approve_or_reject(admin):
    register()
    uid = pending_id(admin)
    assert admin.post(f"/api/members/{uid}/reactivate").status_code == 409
    assert admin.post(f"/api/members/{uid}/activation-link").status_code == 409


def test_reject_erases_personal_data(admin):
    register()
    uid = pending_id(admin)
    assert admin.post(f"/api/members/{uid}/reject").status_code == 204
    assert all(m["email"] != "awa@exemple.fr" for m in admin.get("/api/members").json())
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.email == "awa@exemple.fr")) is None
        assert db.scalar(select(Participant).where(Participant.display_name == "Awa")) is None
        events = db.scalars(select(AuditEvent).where(AuditEvent.entity_id == uid)).all()
        assert "member.signup_rejected" in {e.action for e in events}
        assert "awa@exemple.fr" not in str([e.after for e in events])
    assert register().status_code == 202  # la même adresse peut refaire une demande


def _backdate(email="awa@exemple.fr"):
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        user.signup_requested_at = datetime.now(UTC) - timedelta(days=accounts.SIGNUP_RETENTION_DAYS + 1)
        db.commit()


def test_stale_requests_are_purged_on_new_signup(admin):
    register()
    login(make_client(), "awa@exemple.fr", "faux-mot-de-passe")  # l'échec laisse un événement d'audit lié au compte
    _backdate()
    assert register(email="bob@exemple.fr", name="Bob").status_code == 202  # toute nouvelle demande fait le ménage
    with SessionLocal() as db:
        emails = set(db.scalars(select(User.email)))
    assert "awa@exemple.fr" not in emails and "bob@exemple.fr" in emails


def test_stale_requests_are_purged_without_new_signup(admin):
    register()
    _backdate()
    assert all(m["email"] != "awa@exemple.fr" for m in admin.get("/api/members").json())


def test_reject_after_failed_login_attempt(admin):
    register()
    login(make_client(), "awa@exemple.fr", "faux-mot-de-passe")
    assert admin.post(f"/api/members/{pending_id(admin)}/reject").status_code == 204


def test_pending_requests_are_capped(monkeypatch):
    monkeypatch.setattr(accounts, "MAX_PENDING_SIGNUPS", 1)
    assert register().status_code == 202
    assert register(email="bob@exemple.fr").status_code == 503


def test_change_password_revokes_other_sessions(admin):
    other = make_client()
    assert login(other, ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 200

    r = admin.post("/api/auth/password", json={"current_password": "faux-mot-de-passe", "new_password": "nouveau-mot-de-passe"})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "bad_password"
    r = admin.post("/api/auth/password", json={"current_password": ADMIN_PASSWORD, "new_password": "court"})
    assert r.status_code == 400

    assert admin.post("/api/auth/password", json={"current_password": ADMIN_PASSWORD, "new_password": "nouveau-mot-de-passe"}).status_code == 204
    assert admin.get("/api/auth/me").status_code == 200  # cette session reste ouverte
    assert other.get("/api/auth/me").status_code == 401  # l'autre appareil est déconnecté
    assert login(make_client(), ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 401
    assert login(make_client(), ADMIN_EMAIL, "nouveau-mot-de-passe").status_code == 200


def test_change_password_requires_session_and_csrf(admin):
    body = {"current_password": ADMIN_PASSWORD, "new_password": "nouveau-mot-de-passe"}
    assert make_client().post("/api/auth/password", json=body).status_code == 401
    del admin.headers["X-CSRF-Token"]
    assert admin.post("/api/auth/password", json=body).status_code == 403


CODE = "code-admin-tres-secret"


def _empty_db():
    from app.db import Base, engine
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)


def test_admin_code_creates_principal_admin_once(monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "admin_code", CODE)
    _empty_db()
    body = {"email": "jordan@ferme.fr", "display_name": "Jordan", "password": PASSWORD}
    assert make_client().post("/api/auth/register", json=body).json()["detail"]["code"] == "not_ready"
    r = make_client().post("/api/auth/register", json={**body, "admin_code": "mauvais"})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "bad_admin_code"

    r = make_client().post("/api/auth/register", json={**body, "admin_code": CODE})
    assert r.status_code == 202 and r.json()["admin"] is True
    c = make_client()
    assert login(c, "jordan@ferme.fr", PASSWORD).status_code == 200
    assert c.get("/api/auth/me").json()["profile"] == "PRINCIPAL_ADMIN"

    # Projet créé : le code donne un second administrateur principal (le développeur), actif tout de suite.
    r = make_client().post("/api/auth/register", json={"email": "dev@ferme.fr", "display_name": "Dev", "password": PASSWORD, "admin_code": CODE})
    assert r.status_code == 202 and r.json()["admin"] is True
    d = make_client()
    assert login(d, "dev@ferme.fr", PASSWORD).status_code == 200
    assert d.get("/api/auth/me").json()["profile"] == "PRINCIPAL_ADMIN"
    # Les deux se protègent l'un l'autre.
    jordan_id = next(m for m in d.get("/api/members").json() if m["email"] == "jordan@ferme.fr")["user_id"]
    assert d.post(f"/api/members/{jordan_id}/deactivate").status_code in (403, 409)
    # Un compte existant n'est jamais repris avec le code ; sans code, demande normale en attente.
    r = make_client().post("/api/auth/register", json={**body, "password": "autre-mot-de-passe", "admin_code": CODE})
    assert r.status_code == 202 and "admin" not in r.json()
    assert login(make_client(), "jordan@ferme.fr", PASSWORD).status_code == 200
    make_client().post("/api/auth/register", json={"email": "z@ferme.fr", "display_name": "Z", "password": PASSWORD})
    assert login(make_client(), "z@ferme.fr", PASSWORD).json()["detail"]["code"] == "pending"


def test_short_or_unset_admin_code_is_disabled(monkeypatch):
    from app.core.config import settings
    _empty_db()
    body = {"email": "j@ferme.fr", "display_name": "J", "password": PASSWORD, "admin_code": ""}
    assert make_client().post("/api/auth/register", json=body).status_code == 503
    monkeypatch.setattr(settings, "admin_code", "court")
    r = make_client().post("/api/auth/register", json={**body, "admin_code": "court"})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "bad_admin_code"
