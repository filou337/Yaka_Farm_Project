"""Droit à l'effacement : anonymisation d'un compte par l'administrateur principal."""

from app.db import SessionLocal
from app.models import AuditEvent, Profile
from tests.conftest import create_active_member, login, make_client
from tests.test_operations import purchase
from tests.test_operations import setup  # noqa: F401


def _user_id(admin, email):
    return next(m["user_id"] for m in admin.get("/api/members").json() if m["email"] == email)


def test_anonymize_removes_identity_and_keeps_operations(admin, setup):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    people = {p["display_name"]: p["id"] for p in admin.get("/api/participants").json()}
    op = admin.post("/api/operations", json=purchase(setup) | {"funder_id": people["awa"]}).json()
    uid = _user_id(admin, "awa@exemple.fr")

    r = admin.post(f"/api/members/{uid}/anonymize", json={"confirm": "ANONYMISER"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["display_name"] == "Ancien membre" and out["email"].endswith("@anonyme.invalid") and not out["active"]

    # Accès coupé immédiatement, et impossible de se reconnecter.
    assert member.get("/api/auth/me").status_code == 401
    assert login(make_client(), "awa@exemple.fr", "un-mot-de-passe").status_code == 401

    # L'opération reste, rattachée au nom anonyme.
    assert admin.get(f"/api/operations/{op['id']}").json()["funder_id"] == people["awa"]
    names = {p["id"]: p["display_name"] for p in admin.get("/api/participants").json()}
    assert names[people["awa"]] == "Ancien membre"

    # Plus d'e-mail ni de nom dans le journal d'audit.
    with SessionLocal() as db:
        dump = " ".join(str(e.after) for e in db.query(AuditEvent).all())
    assert "awa@exemple.fr" not in dump and "'awa'" not in dump

    # La même adresse peut resservir pour un nouveau compte.
    assert admin.post("/api/members", json={"email": "awa@exemple.fr", "display_name": "Awa", "profile": "MEMBER"}).status_code == 201


def test_anonymize_needs_confirmation_and_principal_admin(admin):
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    other_admin = create_active_member(admin, "admin2@exemple.fr", Profile.ADMIN)
    uid = _user_id(admin, "awa@exemple.fr")
    assert admin.post(f"/api/members/{uid}/anonymize", json={"confirm": "oui"}).status_code == 400
    assert other_admin.post(f"/api/members/{uid}/anonymize", json={"confirm": "ANONYMISER"}).status_code in (403,)
    me = admin.get("/api/auth/me").json()["user_id"]
    assert admin.post(f"/api/members/{me}/anonymize", json={"confirm": "ANONYMISER"}).status_code == 403
    assert admin.post(f"/api/members/{uid}/anonymize", json={"confirm": "ANONYMISER"}).status_code == 200
    assert admin.post(f"/api/members/{uid}/anonymize", json={"confirm": "ANONYMISER"}).status_code == 409
