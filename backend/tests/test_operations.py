import uuid
from decimal import Decimal

import pytest

from app.models import Currency, Profile
from app.services import money
from tests.conftest import create_active_member


# ------------------------------------------------------------------ aides

@pytest.fixture
def setup(admin):
    """Projet en XOF avec une caisse de chaque devise, une activité et un produit."""
    assert admin.patch("/api/project", json={"cfa_currency": "XOF"}).status_code == 200
    eur = admin.post("/api/treasury-accounts", json={"name": "Banque France", "currency": "EUR", "opening_balance": "1000.00", "opening_date": "2026-01-01"}).json()
    xof = admin.post("/api/treasury-accounts", json={"name": "Caisse terrain", "currency": "XOF", "opening_balance": "0", "opening_date": "2026-01-01"}).json()
    activity = admin.post("/api/activities", json={"name": "Maraîchage"}).json()
    product = admin.post("/api/products", json={"name": "Tomates", "unit": "kg"}).json()
    location = admin.post("/api/locations", json={"name": "Magasin"}).json()
    r = admin.post("/api/stock-movements", json={"kind": "HARVEST", "product_id": product["id"], "location_id": location["id"], "mov_date": "2026-11-01", "quantity": "100"})
    assert r.status_code == 201, r.text
    return {"eur": eur["id"], "xof": xof["id"], "activity": activity["id"], "product": product["id"], "location": location["id"]}


def sale(setup, account="xof", qty="10", price="500", **extra):
    return {
        "type": "SALE", "op_date": "2026-11-20", "account_id": setup[account], "activity_id": setup["activity"], "location_id": setup["location"],
        "lines": [{"product_id": setup["product"], "quantity": qty, "unit_price": price}], **extra,
    }


def purchase(setup, account="eur", lines=None):
    return {
        "type": "PURCHASE", "op_date": "2026-11-18", "account_id": setup[account], "category": "Semences",
        "lines": lines or [{"label": "Graines de tomate", "quantity": "3", "unit_price": "12.335"}],
    }


def balances(client) -> dict[str, str]:
    return {a["name"]: a["balance"] for a in client.get("/api/treasury-accounts").json()}


# ------------------------------------------------------------------ calculs

def test_amounts_are_rounded_per_currency():
    assert money.line_amount(Decimal("3"), Decimal("12.335"), Currency.EUR) == Decimal("37.01")
    assert money.line_amount(Decimal("2.5"), Decimal("333"), Currency.XOF) == Decimal("833")
    assert money.convert(Decimal("100"), Currency.EUR, Currency.XOF) == Decimal("65596")
    assert money.convert(Decimal("655957"), Currency.XAF, Currency.EUR) == Decimal("1000.00")


def test_server_recalculates_total_and_takes_account_currency(admin, setup):
    r = admin.post("/api/operations", json=purchase(setup))
    assert r.status_code == 201, r.text
    op = r.json()
    assert op["currency"] == "EUR"
    assert op["total"] == "37.01"  # 3 x 12,335 arrondi au centime
    assert op["status"] == "DRAFT"
    assert op["paid_on"] == op["op_date"]  # comptant par défaut


# ------------------------------------------------------------------ cycle de vie

def test_full_cycle_creates_cash_entry_only_on_validation(admin, setup):
    op = admin.post("/api/operations", json=sale(setup)).json()
    assert balances(admin)["Caisse terrain"] == "0"

    op = admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]}).json()
    assert op["status"] == "SUBMITTED"
    assert balances(admin)["Caisse terrain"] == "0"

    op = admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]}).json()
    assert op["status"] == "VALIDATED"
    assert Decimal(balances(admin)["Caisse terrain"]) == Decimal("5000")

    p = admin.post("/api/operations", json=purchase(setup)).json()
    p = admin.post(f"/api/operations/{p['id']}/submit", json={"version": p["version"]}).json()
    admin.post(f"/api/operations/{p['id']}/validate", json={"version": p["version"]})
    assert Decimal(balances(admin)["Banque France"]) == Decimal("962.99")


def test_validated_operation_is_frozen(admin, setup):
    op = admin.post("/api/operations", json=sale(setup)).json()
    op = admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]}).json()
    op = admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]}).json()
    assert admin.put(f"/api/operations/{op['id']}", json={**sale(setup, qty="1"), "version": op["version"]}).status_code == 409
    assert admin.delete(f"/api/operations/{op['id']}", params={"version": op["version"]}).status_code == 409
    assert admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]}).status_code == 409


def test_draft_cannot_be_validated_directly(admin, setup):
    op = admin.post("/api/operations", json=sale(setup)).json()
    r = admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]})
    assert r.status_code == 409


def test_rejected_operation_can_be_corrected_and_resubmitted(admin, setup):
    op = admin.post("/api/operations", json=sale(setup)).json()
    op = admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]}).json()
    assert admin.post(f"/api/operations/{op['id']}/reject", json={"version": op["version"], "reason": ""}).status_code == 422
    op = admin.post(f"/api/operations/{op['id']}/reject", json={"version": op["version"], "reason": "Prix erroné"}).json()
    assert op["status"] == "REJECTED"
    assert op["rejection_reason"] == "Prix erroné"
    op = admin.put(f"/api/operations/{op['id']}", json={**sale(setup, price="450"), "version": op["version"]}).json()
    assert op["status"] == "DRAFT"
    assert op["rejection_reason"] is None
    assert Decimal(op["total"]) == Decimal("4500")


def test_stale_version_is_refused(admin, setup):
    op = admin.post("/api/operations", json=sale(setup)).json()
    admin.put(f"/api/operations/{op['id']}", json={**sale(setup, qty="2"), "version": op["version"]})
    r = admin.put(f"/api/operations/{op['id']}", json={**sale(setup, qty="3"), "version": op["version"]})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "version_conflict"


def test_resending_same_id_does_not_duplicate(admin, setup):
    op_id = str(uuid.uuid4())
    first = admin.post("/api/operations", json={**sale(setup), "id": op_id})
    again = admin.post("/api/operations", json={**sale(setup), "id": op_id})
    assert first.status_code == 201 and again.status_code == 200
    assert len(admin.get("/api/operations").json()) == 1


def test_draft_can_be_deleted(admin, setup):
    op = admin.post("/api/operations", json=sale(setup)).json()
    assert admin.delete(f"/api/operations/{op['id']}", params={"version": op["version"]}).status_code == 204
    assert admin.get(f"/api/operations/{op['id']}").status_code == 404


# ------------------------------------------------------------------ contrôles de saisie

@pytest.mark.parametrize("qty,price", [("0", "500"), ("-1", "500"), ("1", "-5")])
def test_invalid_quantities_and_prices_refused(admin, setup, qty, price):
    assert admin.post("/api/operations", json=sale(setup, qty=qty, price=price)).status_code == 400


def test_sale_line_requires_product(admin, setup):
    body = sale(setup)
    body["lines"] = [{"label": "Divers", "quantity": "1", "unit_price": "100"}]
    assert admin.post("/api/operations", json=body).json()["detail"]["code"] == "product_required"


def test_payment_before_operation_refused(admin, setup):
    r = admin.post("/api/operations", json=sale(setup, paid_on="2026-11-01"))
    assert r.json()["detail"]["code"] == "invalid_dates"


def test_reference_from_other_project_or_unknown_refused(admin, setup):
    body = sale(setup)
    body["activity_id"] = str(uuid.uuid4())
    assert admin.post("/api/operations", json=body).json()["detail"]["code"] == "unknown_reference"


def test_cfa_account_needs_project_currency(admin):
    r = admin.post("/api/treasury-accounts", json={"name": "Caisse", "currency": "XAF", "opening_date": "2026-01-01"})
    assert r.json()["detail"]["code"] == "currency_not_configured"


def test_cfa_currency_locked_once_used(admin, setup):
    assert admin.patch("/api/project", json={"cfa_currency": "XAF"}).status_code == 409


def test_duplicate_activity_name_refused(admin, setup):
    assert admin.post("/api/activities", json={"name": "Maraîchage"}).status_code == 409


# ------------------------------------------------------------------ droits

def test_accountant_writes_but_cannot_validate(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    op = accountant.post("/api/operations", json=purchase(setup)).json()
    op = accountant.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]}).json()
    assert accountant.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]}).status_code == 403
    assert admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]}).status_code == 200
    assert accountant.get("/api/treasury-accounts").json()[0]["balance"] is not None


def test_member_has_no_access_to_operations(admin, setup):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    assert member.get("/api/operations").status_code == 403
    assert member.post("/api/operations", json=sale(setup)).status_code == 403


def test_only_principal_admin_sets_currency(admin):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    assert accountant.patch("/api/project", json={"cfa_currency": "XOF"}).status_code == 403


def test_validation_is_audited(admin, setup):
    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import AuditEvent

    op = admin.post("/api/operations", json=sale(setup)).json()
    op = admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]}).json()
    admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]})
    with SessionLocal() as db:
        actions = set(db.scalars(select(AuditEvent.action)).all())
    assert {"operation.created", "operation.submitted", "operation.validated"} <= actions
