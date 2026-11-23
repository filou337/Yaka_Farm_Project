from app.models import Profile
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, create_active_member, login, make_client


def test_health():
    assert make_client().get("/api/health").json() == {"status": "ok"}


def test_login_sets_httponly_session_and_returns_profile():
    c = make_client()
    r = login(c, " JORDAN@exemple.fr ", ADMIN_PASSWORD)  # e-mail normalisé
    assert r.status_code == 200
    assert r.json()["profile"] == "PRINCIPAL_ADMIN"
    assert "httponly" in r.headers.get_list("set-cookie")[0].lower()
    assert c.get("/api/auth/me").json()["email"] == ADMIN_EMAIL


def test_bad_password_and_unknown_email_give_same_error():
    c = make_client()
    a = login(c, ADMIN_EMAIL, "mauvais-mot-de-passe")
    b = login(c, "inconnu@exemple.fr", "mauvais-mot-de-passe")
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()


def test_account_locks_after_repeated_failures():
    c = make_client()
    for _ in range(5):
        login(c, ADMIN_EMAIL, "mauvais-mot-de-passe")
    assert login(c, ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 423


def test_personal_device_flag_follows_session():
    c = make_client()
    r = c.post("/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD, "personal_device": True})
    assert r.json()["personal_device"] is True and r.json()["offline_days"] == 7
    assert c.get("/api/auth/me").json()["personal_device"] is True
    shared = make_client()
    login(shared, ADMIN_EMAIL, ADMIN_PASSWORD)
    assert shared.get("/api/auth/me").json()["personal_device"] is False


def test_me_requires_session():
    assert make_client().get("/api/auth/me").status_code == 401


def test_write_without_csrf_header_is_refused(admin):
    del admin.headers["X-CSRF-Token"]
    r = admin.post("/api/members", json={"email": "a@exemple.fr", "display_name": "A", "profile": "MEMBER"})
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "csrf"


def test_logout_revokes_session(admin):
    assert admin.post("/api/auth/logout").status_code == 204
    admin.cookies.clear()
    assert admin.get("/api/auth/me").status_code == 401


def test_activation_token_is_single_use(admin):
    r = admin.post("/api/members", json={"email": "awa@exemple.fr", "display_name": "Awa", "profile": "MEMBER"})
    token = r.json()["activation_token"]
    c = make_client()
    assert c.post("/api/auth/activate", json={"token": token, "password": "un-mot-de-passe"}).status_code == 204
    assert c.post("/api/auth/activate", json={"token": token, "password": "autre-mot-de-passe"}).status_code == 400


def test_inactive_member_cannot_log_in(admin):
    admin.post("/api/members", json={"email": "awa@exemple.fr", "display_name": "Awa", "profile": "MEMBER"})
    assert login(make_client(), "awa@exemple.fr", "").status_code == 401


def test_short_password_refused(admin):
    r = admin.post("/api/members", json={"email": "awa@exemple.fr", "display_name": "Awa", "profile": "MEMBER"})
    c = make_client()
    r = c.post("/api/auth/activate", json={"token": r.json()["activation_token"], "password": "court"})
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "weak_password"


def test_member_sees_only_own_finance_permissions(admin):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    perms = member.get("/api/auth/me").json()["permissions"]
    assert perms == ["FINANCE:READ:SELF"]
