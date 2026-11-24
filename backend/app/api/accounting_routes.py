"""Espace Comptes et finances : transferts internes, journal de caisse, comptes des membres."""

import uuid
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Context, require
from app.api.finance_schemas import Num, OperationOut, Qty, RejectIn, VersionIn
from app.db import get_db
from app.models import Action, Currency, Direction, Module, Scope, Transfer, TransferStatus
from app.services import finance
from app.services.operations import OperationError
from app.services.permissions import can

router = APIRouter(prefix="/api/finance")


def _err(db: Session, e: OperationError):
    db.rollback()
    raise HTTPException(e.status, {"code": e.code, "message": e.message})


# ---------------------------------------------------------------- Schémas

class TransferIn(BaseModel):
    from_account_id: uuid.UUID
    to_account_id: uuid.UUID
    amount_sent: Qty
    transfer_date: date
    note: Annotated[str, Field(max_length=500)] | None = None


class TransferOut(BaseModel):
    id: uuid.UUID
    status: TransferStatus
    version: int
    transfer_date: date
    from_account_id: uuid.UUID
    to_account_id: uuid.UUID
    amount_sent: Num
    amount_received: Num
    note: str | None
    author_id: uuid.UUID
    decided_by: uuid.UUID | None
    decided_at: datetime | None
    reason: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class LedgerLineOut(BaseModel):
    entry_id: uuid.UUID
    paid_on: date
    direction: Direction
    amount: Num
    balance: Num
    kind: str
    label: str
    operation_id: uuid.UUID | None
    transfer_id: uuid.UUID | None


class LedgerOut(BaseModel):
    account_id: uuid.UUID
    account_name: str
    currency: Currency
    date_from: date | None
    date_to: date
    opening: Num
    closing: Num
    total_in: Num
    total_out: Num
    lines: list[LedgerLineOut]


class MemberTotalsOut(BaseModel):
    currency: Currency
    funded: Num
    sales: Num
    purchases: Num


class MemberAccountOut(BaseModel):
    participant_id: uuid.UUID
    display_name: str
    is_me: bool
    totals: list[MemberTotalsOut]
    validated_count: int
    pending_count: int


# ---------------------------------------------------------------- Transferts

@router.get("/transfers")
def list_transfers(
    ctx: Context = Depends(require(Module.FINANCE, Action.READ)), db: Session = Depends(get_db),
    status: TransferStatus | None = None, limit: Annotated[int, Query(ge=1, le=500)] = 200,
) -> list[TransferOut]:
    q = select(Transfer).where(Transfer.project_id == ctx.membership.project_id)
    if status:
        q = q.where(Transfer.status == status)
    q = q.order_by(Transfer.transfer_date.desc(), Transfer.created_at.desc()).limit(limit)
    return [TransferOut.model_validate(t) for t in db.scalars(q).all()]


@router.post("/transfers", status_code=201)
def create_transfer(body: TransferIn, ctx: Context = Depends(require(Module.FINANCE, Action.WRITE)), db: Session = Depends(get_db)) -> TransferOut:
    try:
        t = finance.create_transfer(db, ctx.membership, finance.TransferInput(**body.model_dump()))
    except OperationError as e:
        _err(db, e)
    db.commit()
    return TransferOut.model_validate(t)


@router.post("/transfers/{transfer_id}/validate")
def validate_transfer(transfer_id: uuid.UUID, body: VersionIn, ctx: Context = Depends(require(Module.FINANCE, Action.VALIDATE)), db: Session = Depends(get_db)) -> TransferOut:
    try:
        t = finance.validate_transfer(db, ctx.membership, transfer_id, body.version)
    except OperationError as e:
        _err(db, e)
    db.commit()
    return TransferOut.model_validate(t)


@router.post("/transfers/{transfer_id}/reject")
def reject_transfer(transfer_id: uuid.UUID, body: RejectIn, ctx: Context = Depends(require(Module.FINANCE, Action.VALIDATE)), db: Session = Depends(get_db)) -> TransferOut:
    try:
        t = finance.reject_transfer(db, ctx.membership, transfer_id, body.version, body.reason)
    except OperationError as e:
        _err(db, e)
    db.commit()
    return TransferOut.model_validate(t)


@router.post("/transfers/{transfer_id}/cancel")
def cancel_transfer(transfer_id: uuid.UUID, body: RejectIn, ctx: Context = Depends(require(Module.FINANCE, Action.VALIDATE)), db: Session = Depends(get_db)) -> TransferOut:
    try:
        t = finance.cancel_transfer(db, ctx.membership, transfer_id, body.version, body.reason)
    except OperationError as e:
        _err(db, e)
    db.commit()
    return TransferOut.model_validate(t)


# ---------------------------------------------------------------- Journal de caisse

@router.get("/accounts/{account_id}/ledger")
def account_ledger(
    account_id: uuid.UUID, ctx: Context = Depends(require(Module.FINANCE, Action.READ)), db: Session = Depends(get_db),
    date_from: Annotated[date | None, Query(alias="from")] = None, date_to: Annotated[date | None, Query(alias="to")] = None,
) -> LedgerOut:
    end = date_to or date.today()
    if date_from and date_from > end:
        raise HTTPException(400, {"code": "bad_period", "message": "La date de début est après la date de fin."})
    try:
        led = finance.ledger(db, ctx.membership.project_id, account_id, date_from, end)
    except OperationError as e:
        _err(db, e)
    return LedgerOut(
        account_id=led.account.id, account_name=led.account.name, currency=led.account.currency, date_from=led.date_from,
        date_to=led.date_to, opening=led.opening, closing=led.closing, total_in=led.total_in, total_out=led.total_out,
        lines=[LedgerLineOut(**vars(line)) for line in led.lines],
    )


# ---------------------------------------------------------------- Comptes des membres

def _member_scope(ctx: Context, participant_id: uuid.UUID | None = None) -> uuid.UUID | None:
    """PROJECT : tous les membres ; SELF : seulement son propre compte. Renvoie le filtre à appliquer."""
    m = ctx.membership
    if can(m, Module.FINANCE, Action.READ, Scope.PROJECT):
        return participant_id
    if participant_id is not None and participant_id != m.participant_id:
        # Ne pas révéler l'existence du compte d'autrui.
        raise HTTPException(404, {"code": "not_found", "message": "Compte introuvable."})
    return m.participant_id


@router.get("/members")
def list_member_accounts(ctx: Context = Depends(require(Module.FINANCE, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[MemberAccountOut]:
    only = _member_scope(ctx)
    rows = finance.member_accounts(db, ctx.membership.project_id, only)
    return [
        MemberAccountOut(
            participant_id=r.participant.id, display_name=r.participant.display_name, is_me=r.participant.id == ctx.membership.participant_id,
            totals=[MemberTotalsOut(currency=c, funded=t.funded, sales=t.sales, purchases=t.purchases) for c, t in sorted(r.by_currency.items())],
            validated_count=r.validated_count, pending_count=r.pending_count,
        )
        for r in rows
    ]


@router.get("/members/{participant_id}/operations")
def member_operations(participant_id: uuid.UUID, ctx: Context = Depends(require(Module.FINANCE, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[OperationOut]:
    pid = _member_scope(ctx, participant_id)
    if not finance.member_accounts(db, ctx.membership.project_id, pid):
        raise HTTPException(404, {"code": "not_found", "message": "Compte introuvable."})
    return [OperationOut.model_validate(op) for op in finance.member_operations(db, ctx.membership.project_id, pid)]
