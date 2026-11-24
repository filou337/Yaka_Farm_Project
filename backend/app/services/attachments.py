"""Justificatifs des opérations : photo de reçu ou PDF (Cahier des charges §9, Architecture §14).

- 5 Mo maximum par fichier, 10 par opération.
- Le type est déterminé par le contenu du fichier, jamais par son nom ni par le navigateur.
- Les photos sont réencodées : vérification que c'est une vraie image, suppression des métadonnées
  (dont la position GPS des téléphones) et réduction à 2 000 px de côté.
- Stockage privé, sous un identifiant aléatoire ; l'accès passe toujours par l'API et les droits
  sur l'opération. Un justificatif d'une opération validée ne se supprime plus.
"""

import hashlib
import io
import os
import re
import uuid
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import Attachment, Membership, Operation, OperationStatus
from app.services import audit
from app.services.operations import OperationError

MAX_BYTES = 5 * 1024 * 1024
MAX_PER_OPERATION = 10
MAX_SIDE = 2000
Image.MAX_IMAGE_PIXELS = 50_000_000  # au-delà : refus (protection contre les « bombes » de décompression)

PDF = "application/pdf"
IMAGE_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


@dataclass
class Prepared:
    data: bytes
    content_type: str
    extension: str


def _storage_dir() -> Path:
    path = Path(settings.attachments_dir)
    path.mkdir(parents=True, exist_ok=True)
    return path


def path_for(key: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", key):  # jamais de chemin construit à partir d'une saisie
        raise ValueError("clé de stockage invalide")
    return _storage_dir() / key


def prepare(raw: bytes) -> Prepared:
    """Contrôle et normalise le fichier reçu. Lève OperationError si le fichier est refusé."""
    if not raw:
        raise OperationError("empty_file", "Le fichier est vide.")
    if len(raw) > MAX_BYTES:
        raise OperationError("file_too_large", "Fichier trop lourd : 5 Mo au maximum.", 413)
    if raw.startswith(b"%PDF-"):
        return Prepared(raw, PDF, "pdf")
    try:
        with Image.open(io.BytesIO(raw)) as img:
            fmt = img.format
            if fmt not in IMAGE_FORMATS:
                raise OperationError("unsupported_type", "Formats acceptés : photo JPEG, PNG ou WebP, ou PDF.", 415)
            img.load()
            img = ImageOps.exif_transpose(img)  # garde le bon sens de la photo avant de retirer l'EXIF
            img.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            if fmt == "PNG":
                img.save(out, "PNG", optimize=True)
                return Prepared(out.getvalue(), "image/png", "png")
            img.convert("RGB").save(out, "JPEG", quality=85, optimize=True)  # sans métadonnées
            return Prepared(out.getvalue(), "image/jpeg", "jpg")
    except OperationError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError):
        raise OperationError("unsupported_type", "Formats acceptés : photo JPEG, PNG ou WebP, ou PDF.", 415)


def clean_filename(name: str | None, extension: str) -> str:
    base = Path(name or "").stem
    base = re.sub(r"[^\w\- ]+", "", base, flags=re.UNICODE).strip()[:80] or "justificatif"
    return f"{base}.{extension}"


def existing(db: Session, actor: Membership, op: Operation, att_id: uuid.UUID) -> Attachment | None:
    """Renvoi d'un envoi déjà reçu (même identifiant fourni par l'appareil) : pas de doublon."""
    att = db.get(Attachment, att_id)
    if att is None:
        return None
    if att.operation_id != op.id or att.author_id != actor.user_id:
        raise OperationError("id_conflict", "Identifiant de justificatif déjà utilisé.", 409)
    return att


def add(db: Session, actor: Membership, op: Operation, raw: bytes, filename: str | None, att_id: uuid.UUID | None = None) -> Attachment:
    count = db.scalar(select(func.count()).select_from(Attachment).where(Attachment.operation_id == op.id))
    if count >= MAX_PER_OPERATION:
        raise OperationError("too_many_files", f"{MAX_PER_OPERATION} justificatifs au maximum par opération.", 409)
    prepared = prepare(raw)
    key = uuid.uuid4().hex
    target = path_for(key)
    tmp = target.with_suffix(".tmp")
    tmp.write_bytes(prepared.data)
    os.replace(tmp, target)  # écriture atomique
    att = Attachment(
        id=att_id or uuid.uuid4(), project_id=op.project_id, operation_id=op.id, storage_key=key,
        filename=clean_filename(filename, prepared.extension), content_type=prepared.content_type,
        size=len(prepared.data), sha256=hashlib.sha256(prepared.data).hexdigest(), author_id=actor.user_id,
    )
    db.add(att)
    audit.record(db, "attachment.added", project_id=op.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id,
                 after={"attachment_id": str(att.id), "type": att.content_type, "size": att.size, "sha256": att.sha256})
    return att


def remove(db: Session, actor: Membership, att: Attachment, op: Operation) -> str:
    """Supprime l'enregistrement ; renvoie la clé du fichier à effacer après validation de la transaction."""
    if op.status in (OperationStatus.SUBMITTED, OperationStatus.VALIDATED):
        raise OperationError("locked", "Le justificatif d'une opération soumise ou validée ne se supprime plus.", 409)
    audit.record(db, "attachment.removed", project_id=op.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id,
                 before={"attachment_id": str(att.id), "sha256": att.sha256})
    db.delete(att)
    return att.storage_key


def purge_for_operation(db: Session, op_id: uuid.UUID) -> list[str]:
    """Suppression d'un brouillon : ses justificatifs partent avec lui. Renvoie les clés à effacer."""
    rows = db.scalars(select(Attachment).where(Attachment.operation_id == op_id)).all()
    keys = [a.storage_key for a in rows]
    for a in rows:
        db.delete(a)
    db.flush()
    return keys


def unlink(keys: list[str]) -> None:
    for key in keys:
        try:
            path_for(key).unlink(missing_ok=True)
        except (OSError, ValueError):
            pass  # un fichier orphelin ne bloque pas l'action ; il n'est plus référencé
