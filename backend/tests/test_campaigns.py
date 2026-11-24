from decimal import Decimal

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import AuditEvent, Profile

from tests.conftest import create_active_member


@pytest.fixture
def ctx(admin):
    admin.patch("/api/project", json={"cfa_currency": "XOF"})
    eur = admin.post("/api/treasury-accounts", json={"name": "Banque", "currency": "EUR", "opening_date": "2026-01-01"}).json()["id"]
    xof = admin.post("/api/treasury-accounts", json={"name": "Caisse", "currency": "XOF", "opening_date": "2026-01-01"}).json()["id"]
    maize = admin.post("/api/activities", json={"name": "Maïs"}).json()["id"]
    poultry = admin.post("/api/activities", json={"name": "Volaille"}).json()["id"]
    product = admin.post("/api/products", json={"name": "Maïs grain", "unit": "kg"}).json()["id"]
    beans = admin.post("/api/products", json={"name": "Haricot", "unit": "kg"}).json()["id"]
    loc = admin.post("/api/locations", json={"name": "Magasin"}).json()["id"]
    camp = admin.post("/api/campaigns", json={"activity_id": maize, "name": "Saison des pluies 2026", "start_date": "2026-05-01"})
    assert camp.status_code == 201, camp.text
    return {"eur": eur, "xof": xof, "maize": maize, "poultry": poultry, "product": product, "beans": beans, "loc": loc, "camp": camp.json()}


def purchase(ctx, amount, **kw):
    return {"type": "PURCHASE", "op_date": "2026-06-10", "account_id": ctx["eur"], "campaign_id": ctx["camp"]["id"],
            "lines": [{"label": "Semences", "quantity": "1", "unit_price": amount}], **kw}


def run_op(client, body, validate=True):
    r = client.post("/api/operations", json=body)
    assert r.status_code == 201, r.text
    op = r.json()
    r = client.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]})
    if r.status_code != 200 or not validate:
        return r
    op = r.json()
    return client.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]})


def harvest(client, ctx, qty, product="product", **kw):
    return client.post("/api/stock-movements", json={
        "kind": "HARVEST", "product_id": ctx[product], "location_id": ctx["loc"], "mov_date": "2026-10-01",
        "quantity": qty, "campaign_id": ctx["camp"]["id"], **kw,
    })


def campaign_result(admin, ctx, currency="EUR"):
    data = admin.get(f"/api/results?currency={currency}").json()
    act = next(a for a in data["activities"] if a["activity_id"] == ctx["maize"])
    return act, next(c for c in act["campaigns"] if c["campaign"]["id"] == ctx["camp"]["id"])


def close(admin, ctx):
    camp = admin.get("/api/campaigns").json()[0]
    return admin.post(f"/api/campaigns/{camp['id']}/close", json={"version": camp["version"]})


def test_operation_takes_activity_of_campaign(admin, ctx):
    op = admin.post("/api/operations", json=purchase(ctx, "100")).json()
    assert op["campaign_id"] == ctx["camp"]["id"] and op["activity_id"] == ctx["maize"]
    r = admin.post("/api/operations", json=purchase(ctx, "100", activity_id=ctx["poultry"]))
    assert r.status_code == 400 and r.json()["detail"]["code"] == "campaign_activity_mismatch"


def test_result_unit_cost_and_provisional(admin, ctx):
    assert run_op(admin, purchase(ctx, "300")).status_code == 200
    assert run_op(admin, purchase(ctx, "100")).status_code == 200
    # Hors campagne mais dans l'activité : compté dans l'activité, pas dans la campagne.
    assert run_op(admin, {**purchase(ctx, "50"), "campaign_id": None, "activity_id": ctx["maize"]}).status_code == 200
    # Brouillon : ignoré.
    admin.post("/api/operations", json=purchase(ctx, "999"))
    assert harvest(admin, ctx, "800").status_code == 201
    sale = {"type": "SALE", "op_date": "2026-10-05", "account_id": ctx["xof"], "location_id": ctx["loc"], "campaign_id": ctx["camp"]["id"],
            "lines": [{"product_id": ctx["product"], "quantity": "500", "unit_price": "655.957"}]}  # 500 € en FCFA
    assert run_op(admin, sale).status_code == 200

    act, camp = campaign_result(admin, ctx)
    assert Decimal(camp["result"]["costs"]) == 400 and Decimal(camp["result"]["sales"]) == 500 and Decimal(camp["result"]["net"]) == 100
    assert camp["provisional"] is True
    assert camp["harvests"][0]["name"] == "Maïs grain" and Decimal(camp["harvests"][0]["quantity"]) == 800
    assert Decimal(camp["unit_cost"]) == Decimal("0.5")  # 400 € / 800 kg
    assert Decimal(act["total"]["costs"]) == 450 and Decimal(act["outside_campaigns"]["costs"]) == 50

    _, camp_xof = campaign_result(admin, ctx, "XOF")
    assert Decimal(camp_xof["result"]["costs"]) == Decimal("262383")  # 400 € à la parité fixe


def test_unit_cost_not_computed_with_several_products(admin, ctx):
    assert run_op(admin, purchase(ctx, "100")).status_code == 200
    _, camp = campaign_result(admin, ctx)
    assert camp["unit_cost"] is None and camp["unit_cost_note"] == "no_harvest"
    harvest(admin, ctx, "10")
    harvest(admin, ctx, "5", product="beans")
    _, camp = campaign_result(admin, ctx)
    assert camp["unit_cost"] is None and camp["unit_cost_note"] == "several_products"


def test_close_blocks_pending_then_protects_campaign(admin, ctx):
    pending = run_op(admin, purchase(ctx, "100"), validate=False).json()
    r = close(admin, ctx)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "pending_operations"
    admin.post(f"/api/operations/{pending['id']}/validate", json={"version": pending["version"]})

    r = close(admin, ctx)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "CLOSED" and r.json()["end_date"] is not None
    _, camp = campaign_result(admin, ctx)
    assert camp["provisional"] is False

    r = admin.post("/api/operations", json=purchase(ctx, "10"))
    assert r.status_code == 409 and r.json()["detail"]["code"] == "campaign_closed"
    assert harvest(admin, ctx, "10").json()["detail"]["code"] == "campaign_closed"
    camp = admin.get("/api/campaigns").json()[0]
    r = admin.put(f"/api/campaigns/{camp['id']}", json={"version": camp["version"], "name": "Autre", "start_date": "2026-05-01"})
    assert r.status_code == 409


def test_reopen_requires_reason_and_is_audited(admin, ctx):
    closed = close(admin, ctx).json()
    r = admin.post(f"/api/campaigns/{closed['id']}/reopen", json={"version": closed["version"], "reason": "  "})
    assert r.status_code == 400
    r = admin.post(f"/api/campaigns/{closed['id']}/reopen", json={"version": closed["version"], "reason": "Facture de transport oubliée"})
    assert r.status_code == 200 and r.json()["status"] == "OPEN"
    assert admin.post("/api/operations", json=purchase(ctx, "10")).status_code == 201
    with SessionLocal() as db:
        reasons = db.scalars(select(AuditEvent.reason).where(AuditEvent.action == "campaign.reopened")).all()
    assert reasons == ["Facture de transport oubliée"]


def test_harvest_campaign_only_for_harvest(admin, ctx):
    harvest(admin, ctx, "10")
    r = admin.post("/api/stock-movements", json={
        "kind": "LOSS", "product_id": ctx["product"], "location_id": ctx["loc"], "mov_date": "2026-10-02",
        "quantity": "1", "reason": "rats", "campaign_id": ctx["camp"]["id"],
    })
    assert r.status_code == 400 and r.json()["detail"]["code"] == "campaign_harvest_only"


def test_permissions(admin, ctx):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    member = create_active_member(admin, "membre@exemple.fr", Profile.MEMBER)
    assert accountant.get("/api/results").status_code == 200
    assert accountant.get("/api/campaigns").status_code == 200
    assert accountant.post("/api/campaigns", json={"activity_id": ctx["maize"], "name": "Contre-saison", "start_date": "2026-11-01"}).status_code == 201
    camp = ctx["camp"]
    assert accountant.post(f"/api/campaigns/{camp['id']}/close", json={"version": camp["version"]}).status_code == 403
    assert member.get("/api/results").status_code == 403
    assert member.post("/api/campaigns", json={"activity_id": ctx["maize"], "name": "X", "start_date": "2026-11-01"}).status_code == 403


def test_validation_rules(admin, ctx):
    r = admin.post("/api/campaigns", json={"activity_id": ctx["maize"], "name": "Saison des pluies 2026", "start_date": "2026-05-01"})
    assert r.status_code == 409
    r = admin.post("/api/campaigns", json={"activity_id": ctx["maize"], "name": "Inversée", "start_date": "2026-05-01", "end_date": "2026-04-01"})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "invalid_dates"
    stale = ctx["camp"]
    admin.put(f"/api/campaigns/{stale['id']}", json={"version": stale["version"], "name": "Pluies 2026", "start_date": "2026-05-01"})
    r = admin.put(f"/api/campaigns/{stale['id']}", json={"version": stale["version"], "name": "Autre", "start_date": "2026-05-01"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "version_conflict"
