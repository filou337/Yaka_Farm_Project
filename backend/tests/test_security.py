"""Tests issus de la revue de sécurité (voir SECURITE.md)."""

import io
import zipfile
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.db import SessionLocal
from app.models import Action, Membership, Module, PermissionGrant, Profile, Scope
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, create_active_member, login, make_client


# ------------------------------------------------------------------ limitation par adresse IP

def test_login_attempts_limited_per_ip(monkeypatch):
    monkeypatch.setattr(settings, "ip_max_attempts", 3)
    c = make_client()
    for _ in range(3):
        assert login(c, f"x{_}@exemple.fr", "mauvais-mot-de-passe").status_code == 401
    r = login(c, ADMIN_EMAIL, ADMIN_PASSWORD)  # même le bon mot de passe est refusé un moment
    assert r.status_code == 429 and r.json()["detail"]["code"] == "rate_limited"


def test_activation_attempts_limited_per_ip(monkeypatch):
    monkeypatch.setattr(settings, "ip_max_attempts", 2)
    c = make_client()
    for _ in range(2):
        c.post("/api/auth/activate", json={"token": "devine", "password": "un-mot-de-passe"})
    assert c.post("/api/auth/activate", json={"token": "devine", "password": "un-mot-de-passe"}).status_code == 429


# ------------------------------------------------------------------ couper l'accès d'un membre

def test_deactivated_member_loses_access_immediately(admin):
    member = create_active_member(admin, "awa@exemple.fr", Profile.ACCOUNTANT)
    user_id = next(m["user_id"] for m in admin.get("/api/members").json() if m["email"] == "awa@exemple.fr")
    assert member.get("/api/auth/me").status_code == 200
    r = admin.post(f"/api/members/{user_id}/deactivate")
    assert r.status_code == 200 and r.json()["active"] is False
    assert member.get("/api/auth/me").status_code == 401  # session révoquée
    assert login(make_client(), "awa@exemple.fr", "un-mot-de-passe").status_code == 401
    # Réactivation : le même mot de passe refonctionne
    assert admin.post(f"/api/members/{user_id}/reactivate").json()["active"] is True
    assert login(make_client(), "awa@exemple.fr", "un-mot-de-passe").status_code == 200


def test_new_activation_link_replaces_password(admin):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    user_id = next(m["user_id"] for m in admin.get("/api/members").json() if m["email"] == "awa@exemple.fr")
    token = admin.post(f"/api/members/{user_id}/activation-link").json()["activation_token"]
    assert member.get("/api/auth/me").status_code == 401
    assert login(make_client(), "awa@exemple.fr", "un-mot-de-passe").status_code == 401  # ancien mot de passe invalide
    c = make_client()
    assert c.post("/api/auth/activate", json={"token": token, "password": "nouveau-mot-de-passe"}).status_code == 204
    assert login(c, "awa@exemple.fr", "nouveau-mot-de-passe").status_code == 200


def test_principal_admin_and_self_are_protected(admin):
    me = admin.get("/api/auth/me").json()["user_id"]
    assert admin.post(f"/api/members/{me}/deactivate").status_code == 403
    delegated = create_active_member(admin, "admin2@exemple.fr", Profile.ADMIN)
    # Admin délégué avec droit de gérer les accès : ne touche ni au principal ni à un autre admin
    with SessionLocal() as db:
        m = db.scalar(select(Membership).join(Membership.user).where(Membership.profile == Profile.ADMIN))
        db.add_all([PermissionGrant(membership_id=m.id, module=Module.ACCESS, action=a, scope=Scope.PROJECT) for a in (Action.READ, Action.WRITE)])
        db.commit()
    create_active_member(admin, "admin3@exemple.fr", Profile.ADMIN)
    ids = {m["email"]: m["user_id"] for m in admin.get("/api/members").json()}
    assert delegated.post(f"/api/members/{ids[ADMIN_EMAIL]}/deactivate").status_code == 403
    assert delegated.post(f"/api/members/{ids['admin3@exemple.fr']}/deactivate").status_code == 403
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    ids = {m["email"]: m["user_id"] for m in admin.get("/api/members").json()}
    assert delegated.post(f"/api/members/{ids['awa@exemple.fr']}/deactivate").status_code == 200


def test_member_cannot_manage_accounts(admin):
    member = create_active_member(admin, "awa@exemple.fr", Profile.ACCOUNTANT)
    me = admin.get("/api/auth/me").json()["user_id"]
    assert member.post(f"/api/members/{me}/activation-link").status_code == 403


# ------------------------------------------------------------------ fichiers Excel piégés

def test_zip_bomb_xlsx_refused(admin):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/worksheets/sheet1.xml", b"0" * (70 * 1024 * 1024))  # 70 Mo de zéros, ~70 Ko compressés
    assert len(buf.getvalue()) < 1024 * 1024
    r = admin.post("/api/imports", data={"kind": "OPERATIONS"}, files={"file": ("bombe.xlsx", buf.getvalue())})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "too_large"


# ------------------------------------------------------------------ montants et dates

@pytest.fixture
def account(admin):
    return admin.post("/api/treasury-accounts", json={"name": "Banque", "currency": "EUR", "opening_date": "2026-01-01"}).json()["id"]


def purchase(account, qty="1", price="10", op_date="2026-11-10"):
    return {"type": "PURCHASE", "op_date": op_date, "account_id": account, "lines": [{"label": "x", "quantity": qty, "unit_price": price}]}


def test_huge_amounts_give_clear_error_not_500(admin, account):
    r = admin.post("/api/operations", json=purchase(account, qty="99999999", price="99999999"))
    assert r.status_code == 400 and r.json()["detail"]["code"] == "too_large"
    r = admin.post("/api/treasury-accounts", json={"name": "B2", "currency": "EUR", "opening_balance": "99999999999999", "opening_date": "2026-01-01"})
    assert r.status_code == 400


def test_future_operation_date_refused(admin, account):
    future = (date.today() + timedelta(days=10)).isoformat()
    assert admin.post("/api/operations", json=purchase(account, op_date=future)).json()["detail"]["code"] == "future_date"


# ------------------------------------------------------------------ en-têtes et informations exposées

def test_no_password_hash_or_tokens_in_member_list(admin):
    create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    body = admin.get("/api/members").text
    assert "password" not in body.replace("has_password", "") and "token" not in body
