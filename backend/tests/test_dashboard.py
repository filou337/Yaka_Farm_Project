from decimal import Decimal

import pytest

from app.models import Profile
from tests.conftest import create_active_member


@pytest.fixture
def data(admin):
    admin.patch("/api/project", json={"cfa_currency": "XOF"})
    eur = admin.post("/api/treasury-accounts", json={"name": "Banque", "currency": "EUR", "opening_balance": "1000", "opening_date": "2026-01-01"}).json()["id"]
    xof = admin.post("/api/treasury-accounts", json={"name": "Caisse", "currency": "XOF", "opening_balance": "0", "opening_date": "2026-01-01"}).json()["id"]
    mar = admin.post("/api/activities", json={"name": "Maraîchage"}).json()["id"]
    ele = admin.post("/api/activities", json={"name": "Élevage"}).json()["id"]
    tom = admin.post("/api/products", json={"name": "Tomates", "unit": "kg"}).json()["id"]
    loc = admin.post("/api/locations", json={"name": "Magasin"}).json()["id"]
    admin.post("/api/stock-movements", json={"kind": "HARVEST", "product_id": tom, "location_id": loc, "mov_date": "2026-09-01", "quantity": "1000", "value": "200"})

    def op(body):
        o = admin.post("/api/operations", json=body).json()
        o = admin.post(f"/api/operations/{o['id']}/submit", json={"version": o["version"]}).json()
        r = admin.post(f"/api/operations/{o['id']}/validate", json={"version": o["version"]})
        assert r.status_code == 200, r.text

    # Vente de 655 957 XOF (= 1 000 EUR) en octobre, maraîchage
    op({"type": "SALE", "op_date": "2026-10-05", "account_id": xof, "activity_id": mar, "location_id": loc,
        "lines": [{"product_id": tom, "quantity": "100", "unit_price": "6559.57"}]})
    # Achat de 300 EUR en novembre, élevage
    op({"type": "PURCHASE", "op_date": "2026-11-10", "account_id": eur, "activity_id": ele, "category": "Alimentation animale",
        "lines": [{"label": "Aliment", "quantity": "10", "unit_price": "30"}]})
    # Un brouillon, non compté
    admin.post("/api/operations", json={"type": "PURCHASE", "op_date": "2026-11-12", "account_id": eur,
                                        "lines": [{"label": "Brouillon", "quantity": "1", "unit_price": "999"}]})
    return {"mar": mar, "ele": ele}


def get(client, **params):
    r = client.get("/api/dashboard", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_totals_converted_and_only_validated(admin, data):
    d = get(admin, currency="EUR", to="2026-11-30")
    assert Decimal(d["totals"]["sales"]) == 1000
    assert Decimal(d["totals"]["purchases"]) == 300
    assert Decimal(d["totals"]["net"]) == 700
    assert {c["currency"]: c["sales"] for c in d["by_currency"]} == {"EUR": "0", "XOF": "655957"}
    assert d["drafts"] == 1 and d["pending_validation"] == 0


def test_display_in_cfa(admin, data):
    d = get(admin, currency="XOF", to="2026-11-30")
    assert Decimal(d["totals"]["sales"]) == 655957
    assert Decimal(d["totals"]["purchases"]) == 196787  # 300 EUR


def test_period_filter_and_months(admin, data):
    d = get(admin, **{"from": "2026-11-01", "to": "2026-11-30"})
    assert Decimal(d["totals"]["sales"]) == 0 and Decimal(d["totals"]["purchases"]) == 300
    d = get(admin, to="2026-11-30")
    assert [m["month"] for m in d["by_month"]] == ["2026-10", "2026-11"]


def test_by_activity_and_activity_filter(admin, data):
    d = get(admin, to="2026-11-30")
    names = {a["name"]: Decimal(a["net"]) for a in d["by_activity"]}
    assert names == {"Maraîchage": 1000, "Élevage": -300}
    d = get(admin, to="2026-11-30", activity_id=data["ele"])
    assert Decimal(d["totals"]["sales"]) == 0 and Decimal(d["totals"]["purchases"]) == 300


def test_treasury_at_date_is_independent_of_period(admin, data):
    d = get(admin, **{"from": "2026-11-01", "to": "2026-11-30"})
    t = {a["name"]: a for a in d["treasury"]}
    assert Decimal(t["Banque"]["balance"]) == 700  # 1000 - 300
    assert Decimal(t["Caisse"]["balance"]) == 655957  # vente d'octobre incluse
    assert Decimal(d["treasury_total"]) == 1700
    # Avant la vente : la caisse est vide
    d = get(admin, to="2026-09-30")
    assert Decimal({a["name"]: a for a in d["treasury"]}["Caisse"]["balance"]) == 0


def test_stock_value_for_admin(admin, data):
    d = get(admin, to="2026-11-30")
    assert Decimal(d["stock_value"]) == 180  # 900 kg restants au coût de 0,20 €


def test_accountant_sees_dashboard_without_stocks(admin, data):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    d = get(accountant, to="2026-11-30")
    assert d["stock_value"] is None and d["low_stock_count"] is None
    assert Decimal(d["totals"]["sales"]) == 1000


def test_member_has_no_dashboard_access(admin, data):
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    assert member.get("/api/dashboard").status_code == 403


def test_invalid_period_and_currency(admin, data):
    assert admin.get("/api/dashboard", params={"from": "2026-12-01", "to": "2026-11-01"}).status_code == 400
    assert admin.get("/api/dashboard", params={"currency": "XAF"}).status_code == 400
