"""Référentiels (activités, produits, caisses) et opérations d'achat / vente."""

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api import finance_schemas as s
from app.api.deps import Context, current_context, require
from app.db import get_db
from app.models import (
    Action, Activity, Attachment, Membership, Module, Operation, OperationStatus, OperationType, Participant, Product,
    Profile, Project, Scope, TreasuryAccount,
)
from app.services import attachments, audit, money, operations
from app.services.permissions import can

router = APIRouter(prefix="/api")


def _err(db: Session, e: operations.OperationError):
    db.rollback()
    raise HTTPException(e.status, {"code": e.code, "message": e.message})


def _forbidden():
    raise HTTPException(403, {"code": "forbidden", "message": "Vous n'avez pas ce droit."})


def _commit_unique(db: Session, what: str) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, {"code": "duplicate", "message": f"{what} existe déjà avec ce nom."})


# ---------------------------------------------------------------- Projet

def _project_out(project: Project) -> s.ProjectOut:
    return s.ProjectOut(id=project.id, name=project.name, cfa_currency=project.cfa_currency, currencies=operations.allowed_currencies(project))


@router.get("/project")
def get_project(ctx: Context = Depends(current_context), db: Session = Depends(get_db)) -> s.ProjectOut:
    return _project_out(db.get(Project, ctx.membership.project_id))


@router.patch("/project")
def update_project(body: s.ProjectSettingsIn, ctx: Context = Depends(current_context), db: Session = Depends(get_db)) -> s.ProjectOut:
    if ctx.membership.profile != Profile.PRINCIPAL_ADMIN:
        _forbidden()
    if body.cfa_currency.value == "EUR":
        raise HTTPException(400, {"code": "invalid_currency", "message": "Choisissez XOF ou XAF."})
    project = db.get(Project, ctx.membership.project_id, with_for_update=True)
    if project.cfa_currency and project.cfa_currency != body.cfa_currency:
        used = db.scalar(select(TreasuryAccount.id).where(TreasuryAccount.project_id == project.id, TreasuryAccount.currency == project.cfa_currency))
        if used:
            raise HTTPException(409, {"code": "currency_in_use", "message": "Des comptes existent déjà dans l'autre franc CFA."})
    before = project.cfa_currency.value if project.cfa_currency else None
    project.cfa_currency = body.cfa_currency
    audit.record(db, "project.currency_set", project_id=project.id, actor_id=ctx.membership.user_id, entity="project", entity_id=project.id, before={"cfa_currency": before}, after={"cfa_currency": body.cfa_currency.value})
    db.commit()
    return _project_out(project)


@router.get("/participants")
def list_participants(ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[s.ParticipantOut]:
    rows = db.scalars(select(Participant).where(Participant.project_id == ctx.membership.project_id).order_by(Participant.display_name)).all()
    return [s.ParticipantOut(id=p.id, display_name=p.display_name) for p in rows]


# ---------------------------------------------------------------- Activités et produits

@router.get("/activities")
def list_activities(ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[s.ActivityOut]:
    rows = db.scalars(select(Activity).where(Activity.project_id == ctx.membership.project_id).order_by(Activity.name)).all()
    return [s.ActivityOut(id=a.id, name=a.name, active=a.active) for a in rows]


@router.post("/activities", status_code=201)
def create_activity(body: s.ActivityIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE)), db: Session = Depends(get_db)) -> s.ActivityOut:
    a = Activity(id=uuid.uuid4(), project_id=ctx.membership.project_id, name=body.name.strip(), active=True)
    db.add(a)
    audit.record(db, "activity.created", project_id=a.project_id, actor_id=ctx.membership.user_id, entity="activity", entity_id=a.id, after={"name": a.name})
    _commit_unique(db, "Une activité")
    return s.ActivityOut(id=a.id, name=a.name, active=a.active)


@router.get("/products")
def list_products(ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[s.ProductOut]:
    rows = db.scalars(select(Product).where(Product.project_id == ctx.membership.project_id).order_by(Product.name)).all()
    return [s.ProductOut(id=p.id, name=p.name, unit=p.unit, active=p.active) for p in rows]


@router.post("/products", status_code=201)
def create_product(body: s.ProductIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE)), db: Session = Depends(get_db)) -> s.ProductOut:
    p = Product(id=uuid.uuid4(), project_id=ctx.membership.project_id, name=body.name.strip(), unit=body.unit.strip(), active=True)
    db.add(p)
    audit.record(db, "product.created", project_id=p.project_id, actor_id=ctx.membership.user_id, entity="product", entity_id=p.id, after={"name": p.name, "unit": p.unit})
    _commit_unique(db, "Un produit")
    return s.ProductOut(id=p.id, name=p.name, unit=p.unit, active=p.active)


# ---------------------------------------------------------------- Caisses et comptes

@router.get("/treasury-accounts")
def list_accounts(ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[s.AccountOut]:
    pid = ctx.membership.project_id
    sees_balance = can(ctx.membership, Module.FINANCE, Action.READ, Scope.PROJECT)
    balances = operations.account_balances(db, pid) if sees_balance else {}
    rows = db.scalars(select(TreasuryAccount).where(TreasuryAccount.project_id == pid).order_by(TreasuryAccount.name)).all()
    return [
        s.AccountOut(id=a.id, name=a.name, currency=a.currency, opening_balance=a.opening_balance, opening_date=a.opening_date,
                     balance=balances.get(a.id) if sees_balance else None, active=a.active)
        for a in rows
    ]


@router.post("/treasury-accounts", status_code=201)
def create_account(body: s.AccountIn, ctx: Context = Depends(require(Module.FINANCE, Action.WRITE)), db: Session = Depends(get_db)) -> s.AccountOut:
    project = db.get(Project, ctx.membership.project_id)
    if abs(body.opening_balance) >= money.MAX_AMOUNT:
        raise HTTPException(400, {"code": "too_large", "message": "Solde d'ouverture démesuré."})
    if body.currency not in operations.allowed_currencies(project):
        raise HTTPException(400, {"code": "currency_not_configured", "message": "Choisissez d'abord le franc CFA du projet (XOF ou XAF) dans les paramètres."})
    a = TreasuryAccount(id=uuid.uuid4(), project_id=project.id, name=body.name.strip(), currency=body.currency, opening_balance=body.opening_balance, opening_date=body.opening_date, active=True)
    db.add(a)
    audit.record(db, "account.created", project_id=project.id, actor_id=ctx.membership.user_id, entity="treasury_account", entity_id=a.id,
                 after={"name": a.name, "currency": a.currency.value, "opening_balance": str(a.opening_balance), "opening_date": a.opening_date.isoformat()})
    _commit_unique(db, "Un compte")
    return s.AccountOut(id=a.id, name=a.name, currency=a.currency, opening_balance=a.opening_balance, opening_date=a.opening_date, balance=a.opening_balance, active=a.active)


# ---------------------------------------------------------------- Opérations

def _to_input(body: s.OperationIn) -> operations.OperationInput:
    return operations.OperationInput(
        type=body.type, op_date=body.op_date, paid_on=body.paid_on, account_id=body.account_id, activity_id=body.activity_id, campaign_id=body.campaign_id, location_id=body.location_id,
        category=body.category, counterparty=body.counterparty, note=body.note, executor_id=body.executor_id, funder_id=body.funder_id,
        lines=[operations.LineInput(label=l.label, quantity=l.quantity, unit_price=l.unit_price, product_id=l.product_id) for l in body.lines],
    )


def _can_touch(m: Membership, op: Operation, action: Action) -> bool:
    """PROJECT : toutes les opérations ; SELF : seulement celles qu'on a saisies."""
    if can(m, Module.OPERATIONS, action, Scope.PROJECT):
        return True
    return op.author_id == m.user_id and can(m, Module.OPERATIONS, action, Scope.SELF)


def _load_for(db: Session, ctx: Context, op_id: uuid.UUID, action: Action) -> None:
    try:
        op = operations.get(db, op_id, ctx.membership.project_id)
    except operations.OperationError as e:
        _err(db, e)
    if not _can_touch(ctx.membership, op, action):
        # Ne pas révéler l'existence d'une opération hors de son périmètre.
        raise HTTPException(404, {"code": "not_found", "message": "Opération introuvable."})


@router.get("/operations")
def list_operations(
    ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)),
    db: Session = Depends(get_db),
    type: OperationType | None = None,
    status: OperationStatus | None = None,
    activity_id: uuid.UUID | None = None,
    campaign_id: uuid.UUID | None = None,
    date_from: Annotated[date | None, Query(alias="from")] = None,
    date_to: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
) -> list[s.OperationOut]:
    m = ctx.membership
    q = select(Operation).where(Operation.project_id == m.project_id).options(selectinload(Operation.lines), selectinload(Operation.attachments))
    if not can(m, Module.OPERATIONS, Action.READ, Scope.PROJECT):
        q = q.where(Operation.author_id == m.user_id)
    if type:
        q = q.where(Operation.type == type)
    if status:
        q = q.where(Operation.status == status)
    if activity_id:
        q = q.where(Operation.activity_id == activity_id)
    if campaign_id:
        q = q.where(Operation.campaign_id == campaign_id)
    if date_from:
        q = q.where(Operation.op_date >= date_from)
    if date_to:
        q = q.where(Operation.op_date <= date_to)
    q = q.order_by(Operation.op_date.desc(), Operation.created_at.desc()).limit(limit)
    return [s.OperationOut.model_validate(op) for op in db.scalars(q).all()]


@router.get("/operations/{op_id}")
def get_operation(op_id: uuid.UUID, ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> s.OperationOut:
    _load_for(db, ctx, op_id, Action.READ)
    return s.OperationOut.model_validate(operations.get(db, op_id, ctx.membership.project_id))


@router.post("/operations", status_code=201)
def create_operation(body: s.OperationCreateIn, response: Response, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE, Scope.SELF)), db: Session = Depends(get_db)) -> s.OperationOut:
    try:
        op, created = operations.create(db, ctx.membership, _to_input(body), body.id)
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    if not created:
        response.status_code = 200
    return s.OperationOut.model_validate(op)


@router.put("/operations/{op_id}")
def update_operation(op_id: uuid.UUID, body: s.OperationUpdateIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE, Scope.SELF)), db: Session = Depends(get_db)) -> s.OperationOut:
    _load_for(db, ctx, op_id, Action.WRITE)
    try:
        op = operations.update(db, ctx.membership, op_id, body.version, _to_input(body))
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    return s.OperationOut.model_validate(op)


@router.delete("/operations/{op_id}", status_code=204)
def delete_operation(op_id: uuid.UUID, version: int, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE, Scope.SELF)), db: Session = Depends(get_db)) -> None:
    _load_for(db, ctx, op_id, Action.WRITE)
    try:
        op = operations.get(db, op_id, ctx.membership.project_id, lock=True)
        keys = attachments.purge_for_operation(db, op.id) if op.status in (OperationStatus.DRAFT, OperationStatus.REJECTED) else []
        operations.delete_draft(db, ctx.membership, op_id, version)
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    attachments.unlink(keys)


@router.post("/operations/{op_id}/submit")
def submit_operation(op_id: uuid.UUID, body: s.VersionIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE, Scope.SELF)), db: Session = Depends(get_db)) -> s.OperationOut:
    _load_for(db, ctx, op_id, Action.WRITE)
    try:
        op = operations.submit(db, ctx.membership, op_id, body.version)
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    return s.OperationOut.model_validate(op)


@router.post("/operations/{op_id}/validate")
def validate_operation(op_id: uuid.UUID, body: s.VersionIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.VALIDATE)), db: Session = Depends(get_db)) -> s.OperationOut:
    try:
        op = operations.validate(db, ctx.membership, op_id, body.version)
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    return s.OperationOut.model_validate(op)


@router.post("/operations/{op_id}/reject")
def reject_operation(op_id: uuid.UUID, body: s.RejectIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.VALIDATE)), db: Session = Depends(get_db)) -> s.OperationOut:
    try:
        op = operations.reject(db, ctx.membership, op_id, body.version, body.reason)
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    return s.OperationOut.model_validate(op)


# ---------------------------------------------------------------- Justificatifs

@router.post("/operations/{op_id}/attachments", status_code=201)
async def add_attachment(
    op_id: uuid.UUID, file: Annotated[UploadFile, File()], response: Response,
    id: Annotated[uuid.UUID | None, Form()] = None,  # fourni par l'appareil : un renvoi ne crée pas de doublon
    ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE, Scope.SELF)), db: Session = Depends(get_db),
) -> s.AttachmentOut:
    _load_for(db, ctx, op_id, Action.WRITE)
    raw = await file.read(attachments.MAX_BYTES + 1)
    op = operations.get(db, op_id, ctx.membership.project_id, lock=True)
    try:
        if id is not None and (found := attachments.existing(db, ctx.membership, op, id)) is not None:
            response.status_code = 200
            return s.AttachmentOut.model_validate(found)
        att = attachments.add(db, ctx.membership, op, raw, file.filename, id)
    except operations.OperationError as e:
        _err(db, e)
    try:
        db.commit()
    except Exception:
        db.rollback()
        attachments.unlink([att.storage_key])
        raise
    return s.AttachmentOut.model_validate(att)


def _attachment_for(db: Session, ctx: Context, att_id: uuid.UUID, action: Action) -> tuple[Attachment, Operation]:
    att = db.get(Attachment, att_id)
    if att is None or att.project_id != ctx.membership.project_id:
        raise HTTPException(404, {"code": "not_found", "message": "Justificatif introuvable."})
    op = operations.get(db, att.operation_id, ctx.membership.project_id)
    if not _can_touch(ctx.membership, op, action):
        raise HTTPException(404, {"code": "not_found", "message": "Justificatif introuvable."})
    return att, op


@router.get("/attachments/{att_id}")
def get_attachment(att_id: uuid.UUID, ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> Response:
    att, _ = _attachment_for(db, ctx, att_id, Action.READ)
    try:
        data = attachments.path_for(att.storage_key).read_bytes()
    except OSError:
        raise HTTPException(410, {"code": "file_missing", "message": "Le fichier de ce justificatif est introuvable sur le serveur."})
    disposition = "inline" if att.content_type.startswith("image/") else "attachment"
    return Response(data, media_type=att.content_type, headers={
        "Content-Disposition": f'{disposition}; filename="{att.filename}"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
    })


@router.delete("/attachments/{att_id}", status_code=204)
def delete_attachment(att_id: uuid.UUID, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE, Scope.SELF)), db: Session = Depends(get_db)) -> None:
    att, op = _attachment_for(db, ctx, att_id, Action.WRITE)
    try:
        key = attachments.remove(db, ctx.membership, att, op)
    except operations.OperationError as e:
        _err(db, e)
    db.commit()
    attachments.unlink([key])
