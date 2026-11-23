import threading
import uuid
from decimal import Decimal

import pytest

from app.models import Profile
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, create_active_member, login, make_client


@pytest.fixture
def ctx(admin):
    admin.patch("/api/project", json={"cfa_currency": "XOF"})
    eur = admin.post("/api/treasury-accounts", json={"name": "Banque", "currency": "EUR", "opening_date": "2026-01-01"}).json()["id"]
    xof = admin.post("/api/treasury-accounts", json={"name": "Caisse", "currency": "XOF", "opening_date": "2026-01-01"}).json()["id"]
    product = admin.post("/api/products", json={"name": "Maïs", "unit": "kg"}).json()["id"]
    loc = admin.post("/api/locations", json={"name": "Magasin"}).json()["id"]
    loc2 = admin.post("/api/locations", json={"name": "Champ nord"}).json()["id"]
    return {"eur": eur, "xof": xof, "product": product, "loc": loc, "loc2": loc2}


def move(client, ctx, kind, **kw):
    body = {"kind": kind, "product_id": ctx["product"], "location_id": ctx["loc"], "mov_date": "2026-11-01", **kw}
    return client.post("/api/stock-movements", json=body)


def run_op(client, body, validate=True):
    op = client.post("/api/operations", json=body).json()
    op = client.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]}).json()
    if not validate:
        return op
    return client.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]})


def purchase(ctx, qty, price, account="eur", location="loc"):
    return {"type": "PURCHASE", "op_date": "2026-11-10", "account_id": ctx[account], "location_id": ctx[location],
            "lines": [{"product_id": ctx["product"], "quantity": qty, "unit_price": price}]}


def sale(ctx, qty, price="1000", location="loc"):
    return {"type": "SALE", "op_date": "2026-11-15", "account_id": ctx["xof"], "location_id": ctx[location],
            "lines": [{"product_id": ctx["product"], "quantity": qty, "unit_price": price}]}


def balance(client, ctx, location="loc"):
    for b in client.get("/api/stocks").json()["balances"]:
        if b["location_id"] == ctx[location]:
            return Decimal(b["quantity"]), Decimal(b["value"]), Decimal(b["unit_cost"])
    return Decimal(0), Decimal(0), Decimal(0)


# ------------------------------------------------------------------ CUMP

def test_weighted_average_cost(admin, ctx):
    assert run_op(admin, purchase(ctx, "100", "2")).status_code == 200  # 100 kg à 2 €
    assert run_op(admin, purchase(ctx, "50", "5")).status_code == 200  # 50 kg à 5 €
    qty, value, cost = balance(admin, ctx)
    assert qty == 150 and value == 450 and cost == 3  # (200 + 250) / 150

    assert run_op(admin, sale(ctx, "30")).status_code == 200  # sortie au CUMP
    qty, value, cost = balance(admin, ctx)
    assert qty == 120 and value == 360 and cost == 3


def test_cfa_purchase_is_valued_in_euro(admin, ctx):
    assert run_op(admin, purchase(ctx, "10", "65595.7", account="xof")).status_code == 200  # 655 957 XOF
    _, value, cost = balance(admin, ctx)
    assert value == Decimal("1000") and cost == Decimal("100")


def test_last_unit_takes_remaining_value(admin, ctx):
    run_op(admin, purchase(ctx, "3", "1"))  # 3 € pour 3 kg
    run_op(admin, purchase(ctx, "3", "1.01"))  # coût moyen non rond
    for q in ("1", "1", "4"):
        assert run_op(admin, sale(ctx, q)).status_code == 200
    qty, value, _ = balance(admin, ctx)
    assert qty == 0 and value == 0  # aucun reliquat d'arrondi


# ------------------------------------------------------------------ pas de stock négatif

def test_sale_beyond_stock_is_refused_and_nothing_published(admin, ctx):
    move(admin, ctx, "HARVEST", quantity="10")
    r = run_op(admin, sale(ctx, "12"))
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "insufficient_stock"
    assert "10 kg disponible" in r.json()["detail"]["message"]
    assert balance(admin, ctx)[0] == 10
    caisse = next(a for a in admin.get("/api/treasury-accounts").json() if a["name"] == "Caisse")
    assert caisse["balance"] == "0"  # pas d'encaissement publié
    ops = admin.get("/api/operations").json()
    assert ops[0]["status"] == "SUBMITTED"  # reste en attente, corrigeable


def test_stock_is_per_location(admin, ctx):
    move(admin, ctx, "HARVEST", quantity="10", location_id=ctx["loc2"])
    assert run_op(admin, sale(ctx, "5")).status_code == 409  # rien au Magasin
    assert run_op(admin, sale(ctx, "5", location="loc2")).status_code == 200


def test_sale_requires_location(admin, ctx):
    body = sale(ctx, "1")
    del body["location_id"]
    assert admin.post("/api/operations", json=body).json()["detail"]["code"] == "location_required"


def test_concurrent_sales_cannot_consume_same_stock(admin, ctx):
    move(admin, ctx, "HARVEST", quantity="100")
    ops = [run_op(admin, sale(ctx, "60"), validate=False) for _ in range(2)]
    results = []

    def validate(op):
        c = make_client()
        login(c, ADMIN_EMAIL, ADMIN_PASSWORD)
        results.append(c.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"]}).status_code)

    threads = [threading.Thread(target=validate, args=(op,)) for op in ops]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == [200, 409]
    assert balance(admin, ctx)[0] == 40


# ------------------------------------------------------------------ mouvements manuels

def test_harvest_loss_and_inventory(admin, ctx):
    assert move(admin, ctx, "HARVEST", quantity="50", value="100").status_code == 201
    assert move(admin, ctx, "LOSS", quantity="5").json()["detail"]["code"] == "reason_required"
    r = move(admin, ctx, "LOSS", quantity="5", reason="Charançons")
    assert r.status_code == 201 and r.json()["value"] == "10"
    r = move(admin, ctx, "ADJUSTMENT", counted_quantity="43", reason="Inventaire de fin de mois")
    assert r.json()["direction"] == "OUT" and r.json()["quantity"] == "2"
    assert move(admin, ctx, "ADJUSTMENT", counted_quantity="43", reason="x").json()["detail"]["code"] == "no_difference"
    qty, value, cost = balance(admin, ctx)
    assert qty == 43 and cost == 2 and value == 86


def test_loss_beyond_stock_refused(admin, ctx):
    move(admin, ctx, "HARVEST", quantity="1")
    assert move(admin, ctx, "LOSS", quantity="2", reason="x").status_code == 409


def test_movement_resend_does_not_duplicate(admin, ctx):
    mid = str(uuid.uuid4())
    assert move(admin, ctx, "HARVEST", quantity="5", id=mid).status_code == 201
    assert move(admin, ctx, "HARVEST", quantity="5", id=mid).status_code == 200
    assert balance(admin, ctx)[0] == 5


def test_low_stock_alert(admin, ctx):
    assert admin.patch(f"/api/products/{ctx['product']}/threshold", json={"alert_threshold": "20"}).status_code == 200
    move(admin, ctx, "HARVEST", quantity="15")
    product = admin.get("/api/stocks").json()["products"][0]
    assert product["low"] is True and product["quantity"] == "15"


def test_movements_history_links_operation(admin, ctx):
    run_op(admin, purchase(ctx, "10", "1"))
    moves = admin.get("/api/stock-movements").json()
    assert moves[0]["kind"] == "PURCHASE" and moves[0]["operation_line_id"] is not None


# ------------------------------------------------------------------ droits (refus par défaut, décision ouverte)

def test_accountant_and_member_have_no_stock_access(admin, ctx):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    for c in (accountant, member):
        assert c.get("/api/stocks").status_code == 403
        assert c.get("/api/stock-movements").status_code == 403
        assert move(c, ctx, "HARVEST", quantity="1").status_code == 403
    # Le comptable doit pouvoir choisir un lieu pour saisir une vente, sans voir les quantités.
    assert accountant.get("/api/locations").status_code == 200
    assert member.get("/api/locations").status_code == 403
