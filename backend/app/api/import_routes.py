"""Import initial Excel / CSV : envoi, correspondance, aperçu, confirmation, validation du lot."""

import uuid
from typing import Annotated

import io

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from openpyxl import Workbook
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Context, require
from app.db import get_db
from app.models import Action, ImportBatch, ImportKind, ImportRowStatus, ImportStatus, Module
from app.services import audit, imports

router = APIRouter(prefix="/api/imports")


class FieldOut(BaseModel):
    key: str
    label: str
    required: bool
    allow_default: bool


class RowOut(BaseModel):
    line_no: int
    raw: dict[str, str]
    status: ImportRowStatus
    errors: list[str] | None


class BatchOut(BaseModel):
    id: uuid.UUID
    kind: ImportKind
    status: ImportStatus
    filename: str
    headers: list[str]
    mapping: dict[str, str]
    defaults: dict[str, str]
    fields: list[FieldOut]
    row_count: int
    counts: dict[str, int]
    rows: list[RowOut] | None = None


class PreviewIn(BaseModel):
    mapping: dict[str, Annotated[str, Field(max_length=255)]]
    defaults: dict[str, Annotated[str, Field(max_length=255)]] = {}


class ConfirmOut(BaseModel):
    imported: int
    skipped: int


class ValidateOut(BaseModel):
    validated: int
    failed: list[dict]


def _out(batch: ImportBatch, with_rows: bool = True) -> BatchOut:
    counts: dict[str, int] = {}
    for r in batch.rows:
        counts[r.status.value] = counts.get(r.status.value, 0) + 1
    return BatchOut(
        id=batch.id, kind=batch.kind, status=batch.status, filename=batch.filename, headers=batch.headers,
        mapping=batch.mapping or {}, defaults={k: str(v) for k, v in (batch.defaults or {}).items()},
        fields=[FieldOut(key=f.key, label=f.label, required=f.required, allow_default=f.allow_default) for f in imports.FIELDS[batch.kind]],
        row_count=batch.row_count, counts=counts,
        rows=[RowOut(line_no=r.line_no, raw=r.raw, status=r.status, errors=r.errors) for r in batch.rows] if with_rows else None,
    )


def _fail(db: Session, e: imports.ImportError_):
    db.rollback()
    raise HTTPException(e.status, {"code": e.code, "message": e.message})


@router.post("", status_code=201)
async def upload(
    kind: Annotated[ImportKind, Form()],
    file: Annotated[UploadFile, File()],
    ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE)),
    db: Session = Depends(get_db),
) -> BatchOut:
    content = await file.read(imports.MAX_BYTES + 1)
    try:
        batch = imports.create_batch(db, ctx.membership, kind, file.filename or "import", content)
    except imports.ImportError_ as e:
        _fail(db, e)
    db.commit()
    return _out(batch)


TEMPLATES = {
    ImportKind.STOCK_OPENING: (
        ["Produit", "Lieu", "Quantité", "Valeur", "Devise", "Date"],
        ["Tomates", "Magasin", 250, 40000, "FCFA", "01/11/2026"],
    ),
    ImportKind.OPERATIONS: (
        ["Date", "Type", "Caisse", "Activité", "Lieu", "Catégorie", "Client / fournisseur", "Produit", "Libellé", "Quantité", "Prix unitaire", "Montant", "Note"],
        ["02/11/2026", "Vente", "Caisse terrain", "Maraîchage", "Magasin", "", "Marché de Thiès", "Tomates", "", 10, 650, "", ""],
    ),
}


@router.get("/template")
def template(kind: ImportKind, ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE))) -> Response:
    headers, example = TEMPLATES[kind]
    wb = Workbook()
    ws = wb.active
    ws.title = "Import"
    ws.append(headers)
    ws.append(example)
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = max(12, len(str(col[0].value)) + 4)
    buf = io.BytesIO()
    wb.save(buf)
    name = "modele_stock_de_depart.xlsx" if kind == ImportKind.STOCK_OPENING else "modele_achats_ventes.xlsx"
    return Response(
        buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("")
def list_batches(ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE)), db: Session = Depends(get_db)) -> list[BatchOut]:
    rows = db.scalars(
        select(ImportBatch).where(ImportBatch.project_id == ctx.membership.project_id).order_by(ImportBatch.created_at.desc()).limit(50)
    ).all()
    return [_out(b, with_rows=False) for b in rows]


@router.get("/{batch_id}")
def get_batch(batch_id: uuid.UUID, ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE)), db: Session = Depends(get_db)) -> BatchOut:
    try:
        return _out(imports.get_batch(db, ctx.membership.project_id, batch_id))
    except imports.ImportError_ as e:
        _fail(db, e)


@router.post("/{batch_id}/preview")
def preview(batch_id: uuid.UUID, body: PreviewIn, ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE)), db: Session = Depends(get_db)) -> BatchOut:
    try:
        batch = imports.get_batch(db, ctx.membership.project_id, batch_id, lock=True)
        imports.preview(db, ctx.membership, batch, body.mapping, body.defaults)
    except imports.ImportError_ as e:
        _fail(db, e)
    db.commit()
    return _out(batch)


@router.post("/{batch_id}/confirm")
def confirm(batch_id: uuid.UUID, ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE)), db: Session = Depends(get_db)) -> ConfirmOut:
    try:
        batch = imports.get_batch(db, ctx.membership.project_id, batch_id, lock=True)
        result = imports.confirm(db, ctx.membership, batch)
    except imports.ImportError_ as e:
        _fail(db, e)
    db.commit()
    return ConfirmOut(imported=result.imported, skipped=result.skipped)


@router.post("/{batch_id}/validate")
def validate_batch(batch_id: uuid.UUID, ctx: Context = Depends(require(Module.OPERATIONS, Action.VALIDATE)), db: Session = Depends(get_db)) -> ValidateOut:
    try:
        batch = imports.get_batch(db, ctx.membership.project_id, batch_id, lock=True)
        result = imports.validate_all(db, ctx.membership, batch)
    except imports.ImportError_ as e:
        _fail(db, e)
    db.commit()
    return ValidateOut(validated=result.validated, failed=[{"line_no": n, "message": m} for n, m in result.failed])


@router.delete("/{batch_id}", status_code=204)
def cancel(batch_id: uuid.UUID, ctx: Context = Depends(require(Module.IMPORTS, Action.WRITE)), db: Session = Depends(get_db)) -> None:
    try:
        batch = imports.get_batch(db, ctx.membership.project_id, batch_id, lock=True)
    except imports.ImportError_ as e:
        _fail(db, e)
    if batch.status != ImportStatus.DRAFT:
        raise HTTPException(409, {"code": "not_draft", "message": "Un import confirmé ne s'annule pas."})
    batch.status = ImportStatus.CANCELLED
    audit.record(db, "import.cancelled", project_id=batch.project_id, actor_id=ctx.membership.user_id, entity="import_batch", entity_id=batch.id)
    db.commit()
