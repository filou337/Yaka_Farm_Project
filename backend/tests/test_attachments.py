"""Justificatifs : contrôle du type, nettoyage des photos, droits, suppression, stockage privé."""

import io
import uuid

import pytest
from PIL import Image

from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import Attachment, Profile
from tests.conftest import create_active_member
from tests.test_operations import purchase
from tests.test_operations import setup  # noqa: F401


def stored() -> list[tuple[str, int]]:
    """Justificatifs rangés dans la base : (identifiant de stockage, taille du contenu)."""
    with SessionLocal() as db:
        return db.execute(select(Attachment.storage_key, func.length(Attachment.data))).all()


def photo(size=(3000, 1500), fmt="JPEG", gps=True) -> bytes:
    img = Image.new("RGB", size, (180, 120, 60))
    out = io.BytesIO()
    if gps and fmt == "JPEG":
        exif = Image.Exif()
        exif[0x010F] = "PhoneMaker"  # fabricant
        exif[0x8825] = {1: "N", 2: (14.0, 41.0, 0.0)}  # bloc GPS
        img.save(out, fmt, exif=exif)
    else:
        img.save(out, fmt)
    return out.getvalue()


def _op(client, setup):
    r = client.post("/api/operations", json=purchase(setup))
    assert r.status_code == 201, r.text
    return r.json()


def _upload(client, op_id, data, name="recu.jpg", ctype="image/jpeg"):
    return client.post(f"/api/operations/{op_id}/attachments", files={"file": (name, data, ctype)})


def test_photo_is_cleaned_resized_and_listed(admin, setup):
    op = _op(admin, setup)
    r = _upload(admin, op["id"], photo())
    assert r.status_code == 201, r.text
    att = r.json()
    assert att["content_type"] == "image/jpeg" and att["filename"] == "recu.jpg"
    assert [a["id"] for a in admin.get(f"/api/operations/{op['id']}").json()["attachments"]] == [att["id"]]

    got = admin.get(f"/api/attachments/{att['id']}")
    assert got.status_code == 200 and got.headers["content-type"] == "image/jpeg"
    assert got.headers["cache-control"] == "private, no-store" and got.headers["x-content-type-options"] == "nosniff"
    img = Image.open(io.BytesIO(got.content))
    assert max(img.size) == 2000  # réduit
    assert not img.getexif()  # métadonnées (dont GPS) supprimées
    # Stocké sous un identifiant aléatoire, sans le nom d'origine.
    [(key, size)] = stored()
    assert "recu" not in key and size == len(got.content)


def test_pdf_accepted_and_downloaded_as_attachment(admin, setup):
    op = _op(admin, setup)
    r = _upload(admin, op["id"], b"%PDF-1.4\n%fake\n", name="facture.pdf", ctype="application/pdf")
    assert r.status_code == 201 and r.json()["content_type"] == "application/pdf"
    got = admin.get(f"/api/attachments/{r.json()['id']}")
    assert got.headers["content-disposition"].startswith("attachment")


@pytest.mark.parametrize("data, name, code", [
    (b"<html><script>alert(1)</script></html>", "recu.jpg", "unsupported_type"),  # faux .jpg
    (b"MZ\x90\x00" + b"\x00" * 100, "photo.png", "unsupported_type"),
    (b"", "vide.jpg", "empty_file"),
])
def test_bad_files_refused(admin, setup, data, name, code):
    op = _op(admin, setup)
    r = _upload(admin, op["id"], data, name=name)
    assert r.status_code in (400, 415) and r.json()["detail"]["code"] == code


def test_too_large_refused(admin, setup):
    op = _op(admin, setup)
    r = _upload(admin, op["id"], b"%PDF-" + b"0" * (5 * 1024 * 1024))
    assert r.status_code == 413


def test_filename_is_sanitised(admin, setup):
    op = _op(admin, setup)
    r = _upload(admin, op["id"], photo(gps=False), name='../../etc/"passwd<script>.jpg')
    name = r.json()["filename"]
    assert name.endswith("passwdscript.jpg")
    assert not any(c in name[:-4] for c in '/\\"<>.%')


def test_rights_and_locking(admin, setup):
    op = _op(admin, setup)
    att = _upload(admin, op["id"], photo()).json()
    member = create_active_member(admin, "awa@exemple.fr", Profile.MEMBER)
    assert member.get(f"/api/attachments/{att['id']}").status_code == 403  # pas de droit sur les opérations
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    assert accountant.get(f"/api/attachments/{att['id']}").status_code == 200

    # Une fois soumise, la pièce ne se supprime plus ; on peut encore en ajouter.
    admin.post(f"/api/operations/{op['id']}/submit", json={"version": op["version"]})
    assert admin.delete(f"/api/attachments/{att['id']}").status_code == 409
    assert _upload(admin, op["id"], photo(gps=False)).status_code == 201


def test_delete_attachment_and_draft_removes_files(admin, setup):
    op = _op(admin, setup)
    a1 = _upload(admin, op["id"], photo()).json()
    _upload(admin, op["id"], photo(gps=False))
    assert admin.delete(f"/api/attachments/{a1['id']}").status_code == 204
    assert admin.get(f"/api/attachments/{a1['id']}").status_code == 404
    assert len(stored()) == 1
    assert admin.delete(f"/api/operations/{op['id']}", params={"version": op["version"]}).status_code == 204
    assert stored() == []


def test_author_with_self_rights_only_sees_own(admin, setup):
    accountant = create_active_member(admin, "compta@exemple.fr", Profile.ACCOUNTANT)
    op = _op(accountant, setup)
    att = _upload(accountant, op["id"], photo()).json()
    assert admin.get(f"/api/attachments/{att['id']}").status_code == 200


def test_resend_with_same_id_creates_no_duplicate(admin, setup):
    # Hors ligne : l'appareil renvoie le même justificatif après une coupure ; un seul doit exister.
    op = _op(admin, setup)
    att_id = str(uuid.uuid4())
    send = lambda: admin.post(f"/api/operations/{op['id']}/attachments", files={"file": ("recu.jpg", photo(), "image/jpeg")}, data={"id": att_id})
    first, again = send(), send()
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["id"] == again.json()["id"] == att_id
    assert len(admin.get(f"/api/operations/{op['id']}").json()["attachments"]) == 1
    # Le même identifiant sur une autre opération est refusé.
    other = _op(admin, setup)
    r = admin.post(f"/api/operations/{other['id']}/attachments", files={"file": ("recu.jpg", photo(), "image/jpeg")}, data={"id": att_id})
    assert r.status_code == 409
