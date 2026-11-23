import io
from datetime import datetime
from decimal import Decimal

import pytest
from openpyxl import Workbook

from app.models import Profile
from app.services.imports import parse_date, parse_decimal
from tests.conftest import create_active_member


@pytest.fixture
def setup(admin):
    admin.patch("/api/project", json={"cfa_currency": "XOF"})
    admin.post("/api/treasury-accounts", json={"name": "Caisse terrain", "currency": "XOF", "opening_date": "2026-01-01"})
    admin.post("/api/treasury-accounts", json={"name": "Banque", "currency": "EUR", "opening_date": "2026-01-01"})
    admin.post("/api/activities", json={"name": "Maraîchage"})
    admin.post("/api/products", json={"name": "Tomates", "unit": "kg"})
    admin.post("/api/products", json={"name": "Oignons", "unit": "kg"})
    admin.post("/api/locations", json={"name": "Magasin"})


def xlsx(rows) -> bytes:
    wb = Workbook()
    for r in rows:
        wb.active.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def upload(client, kind, name, content):
    return client.post("/api/imports", data={"kind": kind}, files={"file": (name, content)})


def stock_balance(client, product):
    for p in client.get("/api/stocks").json()["products"]:
        if p["product_name"] == product:
            return Decimal(p["quantity"])
    return Decimal(0)


# ------------------------------------------------------------------ interprétation

@pytest.mark.parametrize("text,expected", [
    ("1 250,50", "1250.50"), ("1.250,50", "1250.50"), ("1,250.50", "1250.50"), ("1250.5", "1250.5"),
    ("12 500 FCFA", "12500"), ("3,5", "3.5"), ("1 000", "1000"), ("0.1", "0.1"),
])
def test_parse_decimal(text, expected):
    assert parse_decimal(text) == Decimal(expected)


def test_parse_date():
    assert parse_date("20/11/2026").isoformat() == "2026-11-20"
    assert parse_date("2026-11-20").isoformat() == "2026-11-20"
    assert parse_date("5.3.26").isoformat() == "2026-03-05"
    with pytest.raises(ValueError):
        parse_date("31/02/2026")


# ------------------------------------------------------------------ stock de départ (CSV « à la française »)

def test_stock_opening_csv(admin, setup):
    csv = "Produit;Lieu;Quantité;Valeur;Devise\nTomates;Magasin;1 250,5;81 987;FCFA\noignons;magasin;300;;\n".encode("cp1252")
    b = upload(admin, "STOCK_OPENING", "stock.csv", csv).json()
    assert b["mapping"] == {"product": "Produit", "location": "Lieu", "quantity": "Quantité", "value": "Valeur", "currency": "Devise"}
    # La date manque : valeur fixe pour tout le fichier
    r = admin.post(f"/api/imports/{b['id']}/preview", json={"mapping": b["mapping"], "defaults": {}})
    assert r.json()["detail"]["code"] == "missing_fields"
    b = admin.post(f"/api/imports/{b['id']}/preview", json={"mapping": b["mapping"], "defaults": {"mov_date": "01/11/2026"}}).json()
    assert b["counts"] == {"READY": 2}
    assert admin.post(f"/api/imports/{b['id']}/confirm").json() == {"imported": 2, "skipped": 0}
    assert stock_balance(admin, "Tomates") == Decimal("1250.5")
    assert stock_balance(admin, "Oignons") == 300
    tomates = next(x for x in admin.get("/api/stocks").json()["balances"] if x["product_name"] == "Tomates")
    assert Decimal(tomates["value"]) == Decimal("124.988376")  # 81 987 XOF / 655,957 = 124,988376 EUR


# ------------------------------------------------------------------ historique d'opérations (Excel)

def operations_file():
    return xlsx([
        ["Date", "Type", "Caisse", "Produit", "Libellé", "Quantité", "Prix unitaire", "Montant", "Lieu", "Client"],
        [datetime(2026, 11, 2), "Vente", "Caisse terrain", "Tomates", None, 10, 650, None, "Magasin", "Marché"],  # 3 : ok
        ["03/11/2026", "Achat", "Banque", None, "Engrais NPK", None, None, "45,50", None, None],  # 4 : ok (montant seul)
        ["04/11/2026", "Vente", "Caisse terrain", "Mangues", None, 1, 500, None, "Magasin", None],  # 5 : produit inconnu
        ["40/11/2026", "Vente", "Caisse terrain", "Tomates", None, 1, 500, None, "Magasin", None],  # 6 : date impossible
        [datetime(2026, 11, 2), "Vente", "Caisse terrain", "Tomates", None, 10, 650, None, "Magasin", "Marché"],  # 7 : doublon de 3
        ["05/11/2026", "Vente", "Caisse terrain", "Tomates", None, 1, 500, None, None, None],  # 8 : lieu manquant (règle vente)
    ])


def preview_ops(admin, b):
    return admin.post(f"/api/imports/{b['id']}/preview", json={"mapping": b["mapping"], "defaults": {}}).json()


def test_operations_import_full_cycle(admin, setup):
    admin.post("/api/stock-movements", json={"kind": "HARVEST", "product_id": admin.get("/api/products").json()[1]["id"],
                                             "location_id": admin.get("/api/locations").json()[0]["id"], "mov_date": "2026-11-01", "quantity": "100"})
    b = upload(admin, "OPERATIONS", "historique.xlsx", operations_file()).json()
    assert b["row_count"] == 6
    assert b["mapping"]["op_date"] == "Date" and b["mapping"]["unit_price"] == "Prix unitaire" and b["mapping"]["counterparty"] == "Client"

    b = preview_ops(admin, b)
    status = {r["line_no"]: (r["status"], (r["errors"] or [""])[0]) for r in b["rows"]}
    assert status[2][0] == "READY" and status[3][0] == "READY"
    assert status[4][0] == "ERROR" and "Mangues" in status[4][1]
    assert status[5][0] == "ERROR" and "impossible" in status[5][1]
    assert status[6][0] == "DUPLICATE"
    assert status[7][0] == "ERROR" and "lieu" in status[7][1].lower()
    assert admin.get("/api/operations").json() == []  # l'aperçu ne publie rien

    assert admin.post(f"/api/imports/{b['id']}/confirm").json() == {"imported": 2, "skipped": 4}
    ops = admin.get("/api/operations").json()
    assert sorted((o["type"], o["status"], o["total"]) for o in ops) == [("PURCHASE", "SUBMITTED", "45.5"), ("SALE", "SUBMITTED", "6500")]
    assert "Import historique.xlsx, ligne 2" in next(o for o in ops if o["type"] == "SALE")["note"]
    assert admin.post(f"/api/imports/{b['id']}/confirm").status_code == 409  # pas deux fois

    r = admin.post(f"/api/imports/{b['id']}/validate").json()
    assert r == {"validated": 2, "failed": []}
    assert stock_balance(admin, "Tomates") == 90

    # Le même fichier renvoyé : les lignes déjà importées sont des doublons
    b2 = preview_ops(admin, upload(admin, "OPERATIONS", "historique.xlsx", operations_file()).json())
    assert b2["counts"].get("READY", 0) == 0 and b2["counts"]["DUPLICATE"] == 3


def test_validate_all_reports_stock_shortage(admin, setup):
    b = upload(admin, "OPERATIONS", "ventes.xlsx", xlsx([
        ["Date", "Type", "Caisse", "Produit", "Quantité", "Prix unitaire", "Lieu"],
        ["02/11/2026", "Vente", "Caisse terrain", "Tomates", 5, 600, "Magasin"],
    ])).json()
    preview_ops(admin, b)
    admin.post(f"/api/imports/{b['id']}/confirm")
    r = admin.post(f"/api/imports/{b['id']}/validate").json()
    assert r["validated"] == 0 and r["failed"][0]["line_no"] == 2 and "Stock insuffisant" in r["failed"][0]["message"]


def test_defaults_for_whole_file(admin, setup):
    csv = b"jour,libelle,montant\n10/11/2026,Gasoil,30\n11/11/2026,Gasoil,25.5\n"
    b = upload(admin, "OPERATIONS", "depenses.csv", csv).json()
    b = admin.post(f"/api/imports/{b['id']}/preview", json={
        "mapping": b["mapping"], "defaults": {"type": "Achat", "account": "Banque", "category": "Carburant"},
    }).json()
    assert b["counts"] == {"READY": 2}
    admin.post(f"/api/imports/{b['id']}/confirm")
    assert {o["category"] for o in admin.get("/api/operations").json()} == {"Carburant"}


# ------------------------------------------------------------------ garde-fous

def test_bad_files_refused(admin, setup):
    assert upload(admin, "OPERATIONS", "x.pdf", b"%PDF").json()["detail"]["code"] == "bad_format"
    assert upload(admin, "OPERATIONS", "x.xlsx", b"pas un excel").json()["detail"]["code"] == "unreadable"
    assert upload(admin, "OPERATIONS", "x.csv", b"Date;Type\n").json()["detail"]["code"] == "no_data"
    assert upload(admin, "OPERATIONS", "x.csv", b"A;A\n1;2\n").json()["detail"]["code"] == "duplicate_headers"


def test_mapping_to_unknown_column_refused(admin, setup):
    b = upload(admin, "STOCK_OPENING", "s.csv", b"Produit;Lieu;Qte\nTomates;Magasin;1\n").json()
    r = admin.post(f"/api/imports/{b['id']}/preview", json={"mapping": {"product": "Inexistante"}, "defaults": {}})
    assert r.json()["detail"]["code"] == "bad_mapping"


def test_cancelled_import_cannot_be_confirmed(admin, setup):
    b = upload(admin, "STOCK_OPENING", "s.csv", b"Produit;Lieu;Qte;Date\nTomates;Magasin;1;01/11/2026\n").json()
    preview_ops(admin, b)
    assert admin.delete(f"/api/imports/{b['id']}").status_code == 204
    assert admin.post(f"/api/imports/{b['id']}/confirm").status_code == 409


def test_templates_are_importable(admin, setup):
    for kind in ("STOCK_OPENING", "OPERATIONS"):
        r = admin.get("/api/imports/template", params={"kind": kind})
        assert r.status_code == 200 and r.headers["content-type"].startswith("application/vnd.openxmlformats")
        b = upload(admin, kind, "modele.xlsx", r.content).json()
        required = {f["key"] for f in b["fields"] if f["required"]}
        assert required <= set(b["mapping"]), f"{kind}: colonnes non reconnues {required - set(b['mapping'])}"


def test_import_rights(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    assert upload(accountant, "OPERATIONS", "x.csv", b"Date\n01/01/2026\n").status_code == 403
    assert accountant.get("/api/imports").status_code == 403
