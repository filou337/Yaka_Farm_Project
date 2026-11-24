"""Espace Comptes et finances : transferts internes, journal de caisse, comptes des membres."""

import pytest

from app.models import Profile
from tests.conftest import create_active_member
from tests.test_operations import balances, purchase, sale
from tests.test_operations import setup  # noqa: F401  (fixture partagée)


def transfer(setup, src="eur", dst="xof", amount="100", day="2026-11-10", **extra):
    return {"from_account_id": setup[src], "to_account_id": setup[dst], "amount_sent": amount, "transfer_date": day, **extra}


def validated(admin, body):
    r = admin.post("/api/finance/transfers", json=body)
    assert r.status_code == 201, r.text
    t = r.json()
    r = admin.post(f"/api/finance/transfers/{t['id']}/validate", json={"version": t["version"]})
    assert r.status_code == 200, r.text
    return r.json()


def dashboard(client):
    return client.get("/api/dashboard", params={"currency": "EUR", "from": "2026-01-01", "to": "2026-12-31"}).json()


# ------------------------------------------------------------------ transferts

def test_transfer_moves_cash_only_after_validation(admin, setup):
    r = admin.post("/api/finance/transfers", json=transfer(setup))
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["status"] == "SUBMITTED" and t["amount_received"] == "65596"  # 100 EUR à 655,957, arrondi au franc
    assert balances(admin) == {"Banque France": "1000", "Caisse terrain": "0"}
    r = admin.post(f"/api/finance/transfers/{t['id']}/validate", json={"version": t["version"]})
    assert r.status_code == 200 and r.json()["status"] == "VALIDATED"
    assert balances(admin) == {"Banque France": "900", "Caisse terrain": "65596"}


def test_transfer_is_neutral_in_flows(admin, setup):
    validated(admin, transfer(setup))
    d = dashboard(admin)
    assert d["totals"]["sales"] == "0" and d["totals"]["purchases"] == "0"


def test_same_currency_transfer_keeps_amount(admin, setup):
    other = admin.post("/api/treasury-accounts", json={"name": "Caisse Paris", "currency": "EUR", "opening_balance": "0", "opening_date": "2026-01-01"}).json()
    setup = {**setup, "paris": other["id"]}
    t = validated(admin, transfer(setup, dst="paris", amount="12.345"))
    assert t["amount_sent"] == "12.35" and t["amount_received"] == "12.35"
    assert balances(admin)["Caisse Paris"] == "12.35"


@pytest.mark.parametrize("patch, code", [
    ({"amount_sent": "0"}, "invalid_amount"),
    ({"amount_sent": "-5"}, "invalid_amount"),
    ({"transfer_date": "2025-12-31"}, "before_opening"),
    ({"transfer_date": "2099-01-01"}, "future_date"),
])
def test_invalid_transfers_refused(admin, setup, patch, code):
    r = admin.post("/api/finance/transfers", json={**transfer(setup), **patch})
    assert r.status_code == 400 and r.json()["detail"]["code"] == code


def test_same_account_refused(admin, setup):
    r = admin.post("/api/finance/transfers", json=transfer(setup, dst="eur"))
    assert r.status_code == 400 and r.json()["detail"]["code"] == "same_account"


def test_cancel_adds_compensating_entries(admin, setup):
    t = validated(admin, transfer(setup))
    r = admin.post(f"/api/finance/transfers/{t['id']}/cancel", json={"version": t["version"], "reason": "Erreur de compte"})
    assert r.status_code == 200 and r.json()["status"] == "CANCELLED"
    assert balances(admin) == {"Banque France": "1000", "Caisse terrain": "0"}
    lines = admin.get(f"/api/finance/accounts/{setup['eur']}/ledger", params={"from": "2026-01-01"}).json()["lines"]
    assert [l["kind"] for l in lines] == ["TRANSFER", "TRANSFER_CANCEL"]
    # Une seconde annulation est refusée.
    r = admin.post(f"/api/finance/transfers/{t['id']}/cancel", json={"version": t["version"] + 1, "reason": "encore"})
    assert r.status_code == 409


def test_reject_needs_reason_and_has_no_effect(admin, setup):
    t = admin.post("/api/finance/transfers", json=transfer(setup)).json()
    r = admin.post(f"/api/finance/transfers/{t['id']}/reject", json={"version": t["version"], "reason": "  "})
    assert r.status_code == 400
    r = admin.post(f"/api/finance/transfers/{t['id']}/reject", json={"version": t["version"], "reason": "Doublon"})
    assert r.json()["status"] == "REJECTED"
    assert balances(admin) == {"Banque France": "1000", "Caisse terrain": "0"}


def test_stale_version_refused(admin, setup):
    t = admin.post("/api/finance/transfers", json=transfer(setup)).json()
    r = admin.post(f"/api/finance/transfers/{t['id']}/validate", json={"version": t["version"] + 3})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "stale_version"


def test_accountant_proposes_but_cannot_validate(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    r = accountant.post("/api/finance/transfers", json=transfer(setup))
    assert r.status_code == 201
    t = r.json()
    assert accountant.post(f"/api/finance/transfers/{t['id']}/validate", json={"version": t["version"]}).status_code == 403
    assert accountant.get("/api/finance/transfers").status_code == 200


def test_member_has_no_access_to_transfers_or_ledgers(admin, setup):
    member = create_active_member(admin, "membre@exemple.fr", Profile.MEMBER)
    assert member.get("/api/finance/transfers").status_code == 403
    assert member.post("/api/finance/transfers", json=transfer(setup)).status_code == 403
    assert member.get(f"/api/finance/accounts/{setup['eur']}/ledger").status_code == 403


# ------------------------------------------------------------------ journal de caisse

def test_ledger_running_balance_and_period(admin, setup):
    op = admin.post("/api/operations", json=purchase(setup)).json()  # 3 x 12.335 = 37.01 EUR le 18/11
    admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]})
    admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"] + 1})
    validated(admin, transfer(setup, day="2026-11-10"))

    led = admin.get(f"/api/finance/accounts/{setup['eur']}/ledger", params={"from": "2026-01-01", "to": "2026-12-31"}).json()
    assert led["opening"] == "1000" and led["closing"] == "862.99"
    assert [(l["kind"], l["amount"], l["balance"]) for l in led["lines"]] == [("TRANSFER", "100", "900"), ("PURCHASE", "37.01", "862.99")]
    assert led["lines"][0]["label"] == "Transfert vers Caisse terrain"
    assert led["total_in"] == "0" and led["total_out"] == "137.01"

    # Période qui commence après le transfert : il entre dans le solde d'ouverture.
    led = admin.get(f"/api/finance/accounts/{setup['eur']}/ledger", params={"from": "2026-11-15", "to": "2026-12-31"}).json()
    assert led["opening"] == "900" and [l["kind"] for l in led["lines"]] == ["PURCHASE"]


def test_ledger_of_other_project_account_is_not_found(admin, setup):
    import uuid
    r = admin.get(f"/api/finance/accounts/{uuid.uuid4()}/ledger")
    assert r.status_code == 400 and r.json()["detail"]["code"] == "unknown_reference"


# ------------------------------------------------------------------ comptes des membres

def _participants(admin):
    return {p["display_name"]: p["id"] for p in admin.get("/api/participants").json()}


def test_member_accounts_totals(admin, setup):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    people = _participants(admin)
    body = purchase(setup) | {"funder_id": people["awa"], "executor_id": people["Jordan"]}
    op = admin.post("/api/operations", json=body).json()
    admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]})
    admin.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"] + 1})
    s = admin.post("/api/operations", json=sale(setup, executor_id=people["awa"])).json()  # brouillon : en attente

    rows = {r["display_name"]: r for r in admin.get("/api/finance/members").json()}
    assert rows["awa"]["totals"] == [{"currency": "EUR", "funded": "37.01", "sales": "0", "purchases": "0"}]
    assert rows["awa"]["validated_count"] == 1 and rows["awa"]["pending_count"] == 1
    assert rows["Jordan"]["totals"] == [{"currency": "EUR", "funded": "0", "sales": "0", "purchases": "37.01"}]

    ops = admin.get(f"/api/finance/members/{people['awa']}/operations").json()
    assert {o["id"] for o in ops} == {op["id"], s["id"]}

    # Le membre ne voit que son propre compte.
    mine = member.get("/api/finance/members").json()
    assert [r["display_name"] for r in mine] == ["awa"] and mine[0]["is_me"]
    assert member.get(f"/api/finance/members/{people['awa']}/operations").status_code == 200
    assert member.get(f"/api/finance/members/{people['Jordan']}/operations").status_code == 404
