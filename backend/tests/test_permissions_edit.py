"""Écran des droits : Jordan accorde ou retire des droits, avec effet immédiat et trace dans l'audit."""

from app.db import SessionLocal
from app.models import AuditEvent, Profile
from tests.conftest import create_active_member
from tests.test_operations import setup  # noqa: F401


def _uid(admin, email):
    return next(m["user_id"] for m in admin.get("/api/members").json() if m["email"] == email)


def _put(admin, uid, grants, version=None):
    if version is None:
        version = admin.get(f"/api/members/{uid}/permissions").json()["acl_version"]
    return admin.put(f"/api/members/{uid}/permissions", json={"acl_version": version, "grants": grants})


def test_read_permissions_with_defaults(admin):
    create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    p = admin.get(f"/api/members/{_uid(admin, 'compta@exemple.fr')}/permissions").json()
    assert p["profile"] == "ACCOUNTANT" and p["editable"]
    assert {"module": "FINANCE", "action": "WRITE", "scope": "PROJECT", "effect": "ALLOW"} in p["grants"]
    assert len(p["defaults"]) == len(p["grants"])
    assert "OPERATIONS:READ:PROJECT" in p["effective"]


def test_grant_stocks_to_accountant_takes_effect_immediately(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    uid = _uid(admin, "compta@exemple.fr")
    assert accountant.get("/api/stocks").status_code == 403
    grants = admin.get(f"/api/members/{uid}/permissions").json()["grants"] + [{"module": "STOCKS", "action": "READ", "scope": "PROJECT"}]
    r = _put(admin, uid, grants)
    assert r.status_code == 200, r.text
    assert "STOCKS:READ:PROJECT" in r.json()["effective"]
    assert accountant.get("/api/stocks").status_code == 200  # sans se reconnecter


def test_deny_overrides_and_removal(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    uid = _uid(admin, "compta@exemple.fr")
    grants = [g for g in admin.get(f"/api/members/{uid}/permissions").json()["grants"] if g["module"] != "REPORTS"]
    grants.append({"module": "REPORTS", "action": "EXPORT", "scope": "PROJECT", "effect": "DENY"})
    assert _put(admin, uid, grants).status_code == 200
    assert accountant.get("/api/exports/operations").status_code == 403
    assert accountant.get("/api/dashboard", params={"currency": "EUR"}).status_code == 403  # REPORTS:READ retiré


def test_member_personal_export_can_be_granted(admin, setup):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    uid = _uid(admin, "awa@exemple.fr")
    me = member.get("/api/finance/members").json()[0]["participant_id"]
    assert member.get(f"/api/exports/members/{me}").status_code == 403
    grants = admin.get(f"/api/members/{uid}/permissions").json()["grants"] + [{"module": "FINANCE", "action": "EXPORT", "scope": "SELF"}]
    assert _put(admin, uid, grants).status_code == 200
    assert member.get(f"/api/exports/members/{me}").status_code == 200


def test_invalid_grants_refused(admin):
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    uid = _uid(admin, "awa@exemple.fr")
    dup = [{"module": "FINANCE", "action": "READ", "scope": "PROJECT"}, {"module": "FINANCE", "action": "READ", "scope": "PROJECT", "effect": "DENY"}]
    assert _put(admin, uid, dup).json()["detail"]["code"] == "duplicate_grant"
    assert _put(admin, uid, [{"module": "STOCKS", "action": "READ", "scope": "SELF"}]).json()["detail"]["code"] == "invalid_scope"
    assert _put(admin, uid, [{"module": "ACCESS", "action": "WRITE", "scope": "PROJECT"}]).json()["detail"]["code"] == "invalid_scope"
    assert _put(admin, uid, [{"module": "FINANCE", "action": "READ", "scope": "SELF", "effect": "DENY"}]).status_code == 400


def test_stale_version_and_protections(admin):
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    other_admin = create_active_member(admin, "admin2@exemple.fr", Profile.ADMIN)
    uid = _uid(admin, "awa@exemple.fr")
    v = admin.get(f"/api/members/{uid}/permissions").json()["acl_version"]
    assert _put(admin, uid, [], v).status_code == 200
    assert _put(admin, uid, [], v).json()["detail"]["code"] == "stale_version"
    # Un administrateur délégué, même avec ACCESS:WRITE, ne change pas les droits.
    a2 = _uid(admin, "admin2@exemple.fr")
    assert _put(admin, a2, [{"module": "ACCESS", "action": "WRITE", "scope": "PROJECT"}, {"module": "ACCESS", "action": "READ", "scope": "PROJECT"}]).status_code == 200
    assert other_admin.get(f"/api/members/{uid}/permissions").json()["editable"] is False
    assert _put(other_admin, uid, []).status_code == 403
    me = admin.get("/api/auth/me").json()["user_id"]
    assert _put(admin, me, []).status_code == 403


def test_permission_change_is_audited(admin):
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    uid = _uid(admin, "awa@exemple.fr")
    _put(admin, uid, [{"module": "FINANCE", "action": "EXPORT", "scope": "SELF"}])
    with SessionLocal() as db:
        ev = db.query(AuditEvent).filter(AuditEvent.action == "member.permissions_changed").one()
    assert ev.before == {"grants": ["FINANCE:READ:SELF:ALLOW"]} and ev.after == {"grants": ["FINANCE:EXPORT:SELF:ALLOW"]}


def test_self_and_project_on_same_cell_are_merged(admin):
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    uid = _uid(admin, "awa@exemple.fr")
    r = _put(admin, uid, [{"module": "FINANCE", "action": "READ", "scope": "SELF"}, {"module": "FINANCE", "action": "READ", "scope": "PROJECT"}])
    assert r.status_code == 200
    assert r.json()["grants"] == [{"module": "FINANCE", "action": "READ", "scope": "PROJECT", "effect": "ALLOW"}]
