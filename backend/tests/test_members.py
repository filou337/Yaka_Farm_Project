from app.models import Profile
from tests.conftest import create_active_member


def test_principal_admin_creates_and_lists_members(admin):
    r = admin.post("/api/members", json={"email": "Compta@Exemple.fr", "display_name": "Comptable", "profile": "ACCOUNTANT"})
    assert r.status_code == 201
    assert r.json()["email"] == "compta@exemple.fr"
    assert r.json()["active"] is False
    names = [m["display_name"] for m in admin.get("/api/members").json()]
    assert names == ["Comptable", "Jordan"]


def test_duplicate_email_refused(admin):
    body = {"email": "awa@exemple.fr", "display_name": "Awa", "profile": "MEMBER"}
    assert admin.post("/api/members", json=body).status_code == 201
    assert admin.post("/api/members", json=body).status_code == 409


def test_principal_admin_profile_cannot_be_given(admin):
    r = admin.post("/api/members", json={"email": "x@exemple.fr", "display_name": "X", "profile": "PRINCIPAL_ADMIN"})
    assert r.status_code == 400


def test_member_cannot_manage_members(admin):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    assert member.get("/api/members").status_code == 403
    assert member.post("/api/members", json={"email": "b@exemple.fr", "display_name": "B", "profile": "MEMBER"}).status_code == 403


def test_accountant_cannot_manage_access(admin):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    assert accountant.post("/api/members", json={"email": "b@exemple.fr", "display_name": "B", "profile": "MEMBER"}).status_code == 403
    perms = accountant.get("/api/auth/me").json()["permissions"]
    assert "FINANCE:READ:PROJECT" in perms
    assert not any(p.startswith("ACCESS:") or p.startswith("STOCKS:") for p in perms)


def test_delegated_admin_has_no_rights_by_default(admin):
    delegated = create_active_member(admin, "admin2@exemple.fr", Profile.ADMIN)
    assert delegated.get("/api/auth/me").json()["permissions"] == []
    assert delegated.get("/api/members").status_code == 403


def test_member_creation_is_audited(admin):
    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import AuditEvent

    admin.post("/api/members", json={"email": "awa@exemple.fr", "display_name": "Awa", "profile": "MEMBER"})
    with SessionLocal() as db:
        actions = db.scalars(select(AuditEvent.action)).all()
    assert "member.created" in actions
