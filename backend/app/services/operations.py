"""Achats et ventes au comptant : brouillon -> soumise -> validée ou refusée (Architecture §7).

Une opération validée ne se modifie plus. Le serveur recalcule toujours les montants.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    Activity, CashEntry, Currency, Direction, Location, Membership, MovementKind, Operation, OperationLine,
    OperationStatus, OperationType, Participant, Product, Project, TreasuryAccount,
)
from app.services import audit, campaigns, money, stocks


class OperationError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


@dataclass
class LineInput:
    label: str
    quantity: Decimal
    unit_price: Decimal
    product_id: uuid.UUID | None = None


@dataclass
class OperationInput:
    type: OperationType
    op_date: date
    account_id: uuid.UUID
    lines: list[LineInput]
    paid_on: date | None = None
    activity_id: uuid.UUID | None = None
    campaign_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    category: str | None = None
    counterparty: str | None = None
    note: str | None = None
    executor_id: uuid.UUID | None = None
    funder_id: uuid.UUID | None = None


def _now() -> datetime:
    return datetime.now(UTC)


def _in_project(db: Session, model, obj_id, project_id, label: str):
    if obj_id is None:
        return None
    obj = db.get(model, obj_id)
    if obj is None or obj.project_id != project_id:
        raise OperationError("unknown_reference", f"{label} introuvable dans ce projet.")
    return obj


def _snapshot(op: Operation) -> dict:
    return {
        "type": op.type.value, "status": op.status.value, "op_date": op.op_date.isoformat(),
        "currency": op.currency.value, "total": str(op.total), "account_id": str(op.account_id),
        "location_id": str(op.location_id) if op.location_id else None,
        "campaign_id": str(op.campaign_id) if op.campaign_id else None,
        "lines": [{"label": l.label, "quantity": str(l.quantity), "unit_price": str(l.unit_price)} for l in op.lines],
    }


def _apply(db: Session, op: Operation, data: OperationInput, project_id: uuid.UUID) -> None:
    """Contrôle et recopie la saisie dans l'opération, montants recalculés."""
    account = _in_project(db, TreasuryAccount, data.account_id, project_id, "Compte de trésorerie")
    if not account.active:
        raise OperationError("inactive_account", "Ce compte de trésorerie est archivé.")
    try:
        activity_id = campaigns.resolve(db, project_id, data.campaign_id, data.activity_id)
    except campaigns.CampaignError as e:
        raise OperationError(e.code, e.message, e.status) from e
    activity = _in_project(db, Activity, activity_id, project_id, "Activité")
    if activity is not None and not activity.active:
        raise OperationError("inactive_activity", "Cette activité est archivée.")
    location = _in_project(db, Location, data.location_id, project_id, "Lieu de stockage")
    if location is not None and not location.active:
        raise OperationError("inactive_location", "Ce lieu de stockage est archivé.")
    if data.type == OperationType.SALE and location is None:
        raise OperationError("location_required", "Indiquez le lieu de stockage d'où sortent les produits vendus.")
    _in_project(db, Participant, data.executor_id, project_id, "Exécutant")
    _in_project(db, Participant, data.funder_id, project_id, "Financeur")
    if data.paid_on is not None and data.paid_on < data.op_date:
        raise OperationError("invalid_dates", "Le règlement ne peut pas précéder l'opération (V1 : comptant uniquement).")
    if data.op_date > date.today() + timedelta(days=1):
        raise OperationError("future_date", "La date de l'opération ne peut pas être dans le futur.")
    if data.op_date < account.opening_date:
        raise OperationError("invalid_dates", "L'opération est antérieure à l'ouverture du compte.")
    if not data.lines:
        raise OperationError("no_lines", "Ajoutez au moins une ligne.")
    if len(data.lines) > 100:
        raise OperationError("too_many_lines", "100 lignes au maximum par opération.")
    if data.type == OperationType.SALE and any(l.product_id is None for l in data.lines):
        raise OperationError("product_required", "Chaque ligne de vente doit indiquer un produit.")

    currency = account.currency
    op.type = data.type
    op.op_date = data.op_date
    op.paid_on = data.paid_on or data.op_date
    op.account_id = account.id
    op.currency = currency
    op.activity_id = activity_id
    op.campaign_id = data.campaign_id
    op.location_id = data.location_id
    op.category = (data.category or "").strip() or None
    op.counterparty = (data.counterparty or "").strip() or None
    op.note = (data.note or "").strip() or None
    op.executor_id = data.executor_id
    op.funder_id = data.funder_id

    op.lines.clear()
    db.flush()
    total = Decimal(0)
    for position, line in enumerate(data.lines):
        product = _in_project(db, Product, line.product_id, project_id, "Produit")
        if line.quantity <= 0:
            raise OperationError("invalid_quantity", f"Ligne {position + 1} : la quantité doit être positive.")
        if line.unit_price < 0:
            raise OperationError("invalid_price", f"Ligne {position + 1} : le prix ne peut pas être négatif.")
        label = line.label.strip() or (product.name if product else "")
        if not label:
            raise OperationError("missing_label", f"Ligne {position + 1} : indiquez un libellé ou un produit.")
        if line.quantity >= money.MAX_AMOUNT or line.unit_price >= money.MAX_AMOUNT:
            raise OperationError("too_large", f"Ligne {position + 1} : quantité ou prix démesuré.")
        amount = money.line_amount(line.quantity, line.unit_price, currency)
        if amount >= money.MAX_AMOUNT:
            raise OperationError("too_large", f"Ligne {position + 1} : montant démesuré.")
        total += amount
        op.lines.append(OperationLine(
            position=position, product_id=line.product_id, label=label,
            quantity=line.quantity, unit_price=line.unit_price, amount=amount,
        ))
    if total >= money.MAX_AMOUNT:
        raise OperationError("too_large", "Total démesuré.")
    if total <= 0:
        raise OperationError("zero_total", "Le total de l'opération doit être supérieur à zéro.")
    op.total = total


def get(db: Session, op_id: uuid.UUID, project_id: uuid.UUID, *, lock: bool = False) -> Operation:
    q = select(Operation).where(Operation.id == op_id, Operation.project_id == project_id).options(
        selectinload(Operation.lines), selectinload(Operation.attachments)
    )
    if lock:
        q = q.with_for_update()
    op = db.scalar(q)
    if op is None:
        raise OperationError("not_found", "Opération introuvable.", 404)
    return op


def create(db: Session, actor: Membership, data: OperationInput, op_id: uuid.UUID | None = None) -> tuple[Operation, bool]:
    """Renvoie (opération, créée). Un renvoi avec le même identifiant renvoie l'existante sans doublon."""
    if op_id is not None:
        existing = db.get(Operation, op_id)
        if existing is not None:
            if existing.project_id != actor.project_id or existing.author_id != actor.user_id:
                raise OperationError("id_conflict", "Identifiant d'opération déjà utilisé.", 409)
            return get(db, op_id, actor.project_id), False
    op = Operation(id=op_id or uuid.uuid4(), project_id=actor.project_id, author_id=actor.user_id, status=OperationStatus.DRAFT, version=1)
    _apply(db, op, data, actor.project_id)  # contrôles avant tout ajout en base
    db.add(op)
    db.flush()
    audit.record(db, "operation.created", project_id=actor.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id, after=_snapshot(op))
    return op, True


def _check_version(op: Operation, base_version: int) -> None:
    if op.version != base_version:
        raise OperationError("version_conflict", "L'opération a été modifiée entre-temps. Rechargez-la avant de continuer.", 409)


def update(db: Session, actor: Membership, op_id: uuid.UUID, base_version: int, data: OperationInput) -> Operation:
    op = get(db, op_id, actor.project_id, lock=True)
    _check_version(op, base_version)
    if op.status not in (OperationStatus.DRAFT, OperationStatus.REJECTED):
        raise OperationError("not_editable", "Seul un brouillon ou une opération refusée peut être modifié.", 409)
    if data.type != op.type:
        raise OperationError("type_change", "Le type d'une opération ne change pas.")
    before = _snapshot(op)
    _apply(db, op, data, actor.project_id)
    op.status = OperationStatus.DRAFT  # une opération refusée corrigée redevient un brouillon
    op.rejection_reason = None
    op.version += 1
    audit.record(db, "operation.updated", project_id=actor.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id, before=before, after=_snapshot(op))
    return op


def delete_draft(db: Session, actor: Membership, op_id: uuid.UUID, base_version: int) -> None:
    op = get(db, op_id, actor.project_id, lock=True)
    _check_version(op, base_version)
    if op.status not in (OperationStatus.DRAFT, OperationStatus.REJECTED):
        raise OperationError("not_deletable", "Une opération soumise ou validée ne se supprime pas.", 409)
    audit.record(db, "operation.deleted", project_id=actor.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id, before=_snapshot(op))
    db.delete(op)


def _check_campaign_open(db: Session, op: Operation) -> None:
    """Verrouille la campagne (partagé) : une clôture simultanée attend la fin de la transaction."""
    try:
        campaigns.resolve(db, op.project_id, op.campaign_id, op.activity_id, shared=True)
    except campaigns.CampaignError as e:
        raise OperationError(e.code, e.message, e.status) from e


def submit(db: Session, actor: Membership, op_id: uuid.UUID, base_version: int) -> Operation:
    op = get(db, op_id, actor.project_id, lock=True)
    _check_version(op, base_version)
    if op.status != OperationStatus.DRAFT:
        raise OperationError("bad_status", "Seul un brouillon peut être soumis.", 409)
    _check_campaign_open(db, op)
    op.status = OperationStatus.SUBMITTED
    op.submitted_at = _now()
    op.version += 1
    audit.record(db, "operation.submitted", project_id=actor.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id)
    return op


def validate(db: Session, actor: Membership, op_id: uuid.UUID, base_version: int) -> Operation:
    """Validation définitive : écriture de caisse du montant total, dans la même transaction."""
    op = get(db, op_id, actor.project_id, lock=True)
    _check_version(op, base_version)
    if op.status != OperationStatus.SUBMITTED:
        raise OperationError("bad_status", "Seule une opération soumise peut être validée.", 409)
    # Contrôle de cohérence : le total enregistré doit correspondre aux lignes.
    if sum((l.amount for l in op.lines), Decimal(0)) != op.total:
        raise OperationError("inconsistent_total", "Total incohérent avec les lignes.", 409)
    # Ordre des verrous : opération, campagne, soldes de stock, puis compte de trésorerie.
    _check_campaign_open(db, op)
    # Effets sur les stocks : sorties pour une vente, entrées pour un achat de produit stocké.
    if op.location_id is not None:
        kind = MovementKind.SALE if op.type == OperationType.SALE else MovementKind.PURCHASE
        direction = Direction.OUT if op.type == OperationType.SALE else Direction.IN
        reqs = [
            stocks.MoveRequest(
                product_id=l.product_id, location_id=op.location_id, direction=direction, kind=kind,
                quantity=l.quantity, mov_date=op.op_date, operation_line_id=l.id,
                value=l.amount if direction == Direction.IN else None, currency=op.currency,
            )
            for l in op.lines if l.product_id is not None
        ]
        try:
            stocks.apply_moves(db, op.project_id, actor.user_id, reqs)
        except stocks.StockError as e:
            raise OperationError(e.code, e.message, e.status) from e
    account = db.get(TreasuryAccount, op.account_id, with_for_update=True)
    if account.currency != op.currency:
        raise OperationError("currency_mismatch", "La devise du compte ne correspond plus à celle de l'opération.", 409)
    db.add(CashEntry(
        project_id=op.project_id, operation_id=op.id, account_id=op.account_id,
        direction=Direction.IN if op.type == OperationType.SALE else Direction.OUT,
        amount=op.total, paid_on=op.paid_on,
    ))
    op.status = OperationStatus.VALIDATED
    op.decided_by = actor.user_id
    op.decided_at = _now()
    op.version += 1
    audit.record(db, "operation.validated", project_id=actor.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id, after=_snapshot(op))
    return op


def reject(db: Session, actor: Membership, op_id: uuid.UUID, base_version: int, reason: str) -> Operation:
    reason = reason.strip()
    if not reason:
        raise OperationError("reason_required", "Indiquez le motif du refus.")
    op = get(db, op_id, actor.project_id, lock=True)
    _check_version(op, base_version)
    if op.status != OperationStatus.SUBMITTED:
        raise OperationError("bad_status", "Seule une opération soumise peut être refusée.", 409)
    op.status = OperationStatus.REJECTED
    op.rejection_reason = reason
    op.decided_by = actor.user_id
    op.decided_at = _now()
    op.version += 1
    audit.record(db, "operation.rejected", project_id=actor.project_id, actor_id=actor.user_id, entity="operation", entity_id=op.id, reason=reason)
    return op


def account_balances(db: Session, project_id: uuid.UUID) -> dict[uuid.UUID, Decimal]:
    """Solde = solde d'ouverture + encaissements - décaissements validés."""
    signed = func.sum(case((CashEntry.direction == Direction.IN, CashEntry.amount), else_=-CashEntry.amount))
    rows = db.execute(
        select(CashEntry.account_id, signed).where(CashEntry.project_id == project_id).group_by(CashEntry.account_id)
    ).all()
    moves = {acc_id: total for acc_id, total in rows}
    accounts = db.scalars(select(TreasuryAccount).where(TreasuryAccount.project_id == project_id)).all()
    return {a.id: a.opening_balance + moves.get(a.id, Decimal(0)) for a in accounts}


def allowed_currencies(project: Project) -> list[Currency]:
    return [Currency.EUR] + ([project.cfa_currency] if project.cfa_currency else [])
