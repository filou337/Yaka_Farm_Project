"""Exports Excel / CSV : contenu, format français, droits, protection contre les formules, audit."""

import io

from openpyxl import load_workbook

from app.db import SessionLocal
from app.models import AuditEvent, Profile
from tests.conftest import create_active_member
from tests.test_operations import purchase, sale
from tests.test_operations import setup  # noqa: F401


def _validate(client, body):
    op = client.post("/api/operations", json=body).json()
    client.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]})
    r = client.post(f"/api/operations/{op['id']}/validate", json={"version": op["version"] + 1})
    assert r.status_code == 200, r.text
    return r.json()


def _xlsx(r):
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert r.headers["cache-control"] == "no-store"
    return load_workbook(io.BytesIO(r.content))


def test_operations_xlsx_has_numbers_dates_and_lines(admin, setup):
    _validate(admin, purchase(setup))
    _validate(admin, sale(setup))
    wb = _xlsx(admin.get("/api/exports/operations"))
    assert wb.sheetnames == ["Opérations", "Lignes"]
    ops = list(wb["Opérations"].values)
    assert ops[0][:6] == ("Date", "Type", "État", "Caisse", "Devise", "Total")
    first = ops[1]
    assert first[1] == "Achat" and first[2] == "Validée" and float(first[5]) == 37.01
    assert first[0].strftime("%d/%m/%Y") == "18/11/2026"  # vraie date Excel
    lines = list(wb["Lignes"].values)
    assert len(lines) == 3 and lines[2][4] == "Tomates"


def test_operations_filters(admin, setup):
    _validate(admin, purchase(setup))
    _validate(admin, sale(setup))
    wb = _xlsx(admin.get("/api/exports/operations", params={"type": "SALE"}))
    assert [r[1] for r in list(wb["Opérations"].values)[1:]] == ["Vente"]


def test_csv_is_french_excel_friendly(admin, setup):
    _validate(admin, purchase(setup))
    r = admin.get("/api/exports/operations", params={"format": "csv"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.content.startswith(b"\xef\xbb\xbf")  # BOM : accents corrects dans Excel
    text = r.content.decode("utf-8-sig")
    header, row = text.splitlines()[:2]
    assert header.startswith("Date;Type;État;Caisse;Devise;Total")
    assert row.startswith("18/11/2026;Achat;Validée;Banque France;EUR;37,01;")


def test_formula_injection_is_neutralised(admin, setup):
    body = purchase(setup) | {"counterparty": "=HYPERLINK(\"http://evil\")", "note": "+33 6 00"}
    _validate(admin, body)
    wb = _xlsx(admin.get("/api/exports/operations"))
    row = list(wb["Opérations"].values)[1]
    assert row[10] == "'=HYPERLINK(\"http://evil\")" and row[13] == "'+33 6 00"
    cell = wb["Opérations"]["K2"]
    assert cell.data_type == "s"
    csv = admin.get("/api/exports/operations", params={"format": "csv"}).content.decode("utf-8-sig")
    assert ";'=HYPERLINK" in csv.replace('"', "")


def test_ledger_transfers_members_and_stocks_exports(admin, setup):
    _validate(admin, purchase(setup))
    t = admin.post("/api/finance/transfers", json={"from_account_id": setup["eur"], "to_account_id": setup["xof"], "amount_sent": "100", "transfer_date": "2026-11-10"}).json()
    admin.post(f"/api/finance/transfers/{t['id']}/validate", json={"version": t["version"]})

    rows = list(_xlsx(admin.get(f"/api/exports/ledger/{setup['eur']}", params={"from": "2026-01-01", "to": "2026-12-31"})).active.values)
    assert rows[1][1] == "Solde d'ouverture" and float(rows[1][5]) == 1000
    assert [r[1] for r in rows[2:4]] == ["Transfert", "Achat"]
    assert rows[-1][1] == "Solde de clôture" and float(rows[-1][5]) == 862.99

    rows = list(_xlsx(admin.get("/api/exports/transfers")).active.values)
    assert rows[1][1:3] == ("Banque France", "Caisse terrain") and rows[1][7] == "Validé"

    assert len(list(_xlsx(admin.get("/api/exports/members")).active.values)) >= 2

    wb = _xlsx(admin.get("/api/exports/stocks"))
    assert wb.sheetnames == ["Soldes", "Mouvements"]
    assert list(wb["Soldes"].values)[1][:4] == ("Tomates", "kg", "Magasin", 100)


def test_export_is_audited(admin, setup):
    admin.get("/api/exports/operations", params={"format": "csv", "type": "SALE"})
    with SessionLocal() as db:
        ev = db.query(AuditEvent).filter(AuditEvent.action == "export.downloaded").one()
    assert ev.entity_id == "operations" and ev.after["format"] == "csv" and ev.after["type"] == "SALE"


def test_export_rights(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    assert accountant.get("/api/exports/operations").status_code == 200
    assert accountant.get("/api/exports/transfers").status_code == 200
    assert accountant.get("/api/exports/stocks").status_code == 403  # pas de droit de lecture des stocks
    for path in ("operations", "transfers", "members", "stocks"):
        assert member.get(f"/api/exports/{path}").status_code == 403
    me = {p["display_name"]: p["id"] for p in admin.get("/api/participants").json()}
    # Export personnel : pas accordé par défaut aux membres.
    assert member.get(f"/api/exports/members/{me['awa']}").status_code == 403
    assert accountant.get(f"/api/exports/members/{me['awa']}").status_code == 200
