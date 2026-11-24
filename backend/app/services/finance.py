"""Espace Comptes et finances : transferts internes, journal de caisse et comptes des membres.

- Un transfert interne relie deux écritures de caisse (sortie puis entrée) : il change les soldes
  mais reste neutre dans les flux (ventes, achats) du tableau de bord.
- Entre l'euro et le franc CFA, le montant reçu est calculé à la parité fixe ; les frais éventuels
  sont un achat distinct (Cahier des charges §7 et §11).
- Un transfert validé ne se modifie pas : l'annulation ajoute deux écritures de compensation.
"""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    CashEntry, Currency, Direction, Membership, Operation, OperationStatus, OperationType, Participant, Project,
    Transfer, TransferStatus, TreasuryAccount,
)
from app.services import audit, money
from app.services.operations import OperationError, allowed_currencies

ZERO = Decimal(0)


def _now() -> datetime:
    return datetime.now(UTC)


# ---------------------------------------------------------------- Transferts internes

@dataclass
class TransferInput:
    from_account_id: uuid.UUID
    to_account_id: uuid.UUID
    amount_sent: Decimal
    transfer_date: date
    note: str | None = None


def _account(db: Session, account_id: uuid.UUID, project_id: uuid.UUID, label: str) -> TreasuryAccount:
    acc = db.get(TreasuryAccount, account_id)
    if acc is None or acc.project_id != project_id:
        raise OperationError("unknown_reference", f"{label} introuvable dans ce projet.")
    return acc


def received_amount(amount: Decimal, source: Currency, target: Currency) -> Decimal:
    """Montant crédité sur le compte d'arrivée : identique, ou converti à la parité fixe EUR/FCFA."""
    if source == target:
        return amount
    return money.convert(amount, source, target)


def create_transfer(db: Session, actor: Membership, data: TransferInput) -> Transfer:
    pid = actor.project_id
    src = _account(db, data.from_account_id, pid, "Compte de départ")
    dst = _account(db, data.to_account_id, pid, "Compte d'arrivée")
    if src.id == dst.id:
        raise OperationError("same_account", "Choisissez deux comptes différents.")
    if not src.active or not dst.active:
        raise OperationError("inactive_account", "Un des comptes est archivé.")
    allowed = allowed_currencies(db.get(Project, pid))
    if src.currency not in allowed or dst.currency not in allowed:
        raise OperationError("currency_not_configured", "Devise non configurée pour ce projet.")
    amount = money.round_amount(data.amount_sent, src.currency)
    if amount <= 0:
        raise OperationError("invalid_amount", "Le montant doit être positif.")
    if amount >= money.MAX_AMOUNT:
        raise OperationError("too_large", "Montant démesuré.")
    if data.transfer_date > date.today() + timedelta(days=1):
        raise OperationError("future_date", "La date du transfert ne peut pas être dans le futur.")
    if data.transfer_date < max(src.opening_date, dst.opening_date):
        raise OperationError("before_opening", "Le transfert est antérieur à l'ouverture d'un des comptes.")
    note = (data.note or "").strip() or None
    t = Transfer(
        id=uuid.uuid4(), project_id=pid, status=TransferStatus.SUBMITTED, version=1, transfer_date=data.transfer_date,
        from_account_id=src.id, to_account_id=dst.id, amount_sent=amount,
        amount_received=received_amount(amount, src.currency, dst.currency), note=note, author_id=actor.user_id,
    )
    db.add(t)
    audit.record(db, "transfer.created", project_id=pid, actor_id=actor.user_id, entity="transfer", entity_id=t.id, after=_snapshot(t, src, dst))
    return t


def _snapshot(t: Transfer, src: TreasuryAccount, dst: TreasuryAccount) -> dict:
    return {
        "status": t.status.value, "date": t.transfer_date.isoformat(), "from": src.name, "to": dst.name,
        "sent": f"{t.amount_sent} {src.currency.value}", "received": f"{t.amount_received} {dst.currency.value}",
    }


def get_transfer(db: Session, transfer_id: uuid.UUID, project_id: uuid.UUID, *, lock: bool = False) -> Transfer:
    t = db.get(Transfer, transfer_id, with_for_update=lock)
    if t is None or t.project_id != project_id:
        raise OperationError("not_found", "Transfert introuvable.", 404)
    return t


def _decide(db: Session, actor: Membership, transfer_id: uuid.UUID, version: int, expected: TransferStatus) -> tuple[Transfer, TreasuryAccount, TreasuryAccount]:
    t = get_transfer(db, transfer_id, actor.project_id, lock=True)
    if t.version != version:
        raise OperationError("stale_version", "Ce transfert a été modifié entre-temps. Rechargez la page.", 409)
    if t.status != expected:
        raise OperationError("bad_status", "Ce transfert n'est plus dans l'état attendu.", 409)
    # Verrous des comptes toujours dans le même ordre, pour éviter les interblocages.
    first, second = sorted([t.from_account_id, t.to_account_id])
    accounts = {a: db.get(TreasuryAccount, a, with_for_update=True) for a in (first, second)}
    return t, accounts[t.from_account_id], accounts[t.to_account_id]


def _entries(db: Session, t: Transfer, src: TreasuryAccount, dst: TreasuryAccount, *, reverse: bool, on: date) -> None:
    out_dir, in_dir = (Direction.IN, Direction.OUT) if reverse else (Direction.OUT, Direction.IN)
    db.add(CashEntry(project_id=t.project_id, transfer_id=t.id, account_id=src.id, direction=out_dir, amount=t.amount_sent, paid_on=on))
    db.add(CashEntry(project_id=t.project_id, transfer_id=t.id, account_id=dst.id, direction=in_dir, amount=t.amount_received, paid_on=on))


def validate_transfer(db: Session, actor: Membership, transfer_id: uuid.UUID, version: int) -> Transfer:
    t, src, dst = _decide(db, actor, transfer_id, version, TransferStatus.SUBMITTED)
    if src.currency == dst.currency and t.amount_received != t.amount_sent:
        raise OperationError("inconsistent_amount", "Montants incohérents.", 409)
    _entries(db, t, src, dst, reverse=False, on=t.transfer_date)
    t.status = TransferStatus.VALIDATED
    t.decided_by, t.decided_at = actor.user_id, _now()
    t.version += 1
    audit.record(db, "transfer.validated", project_id=t.project_id, actor_id=actor.user_id, entity="transfer", entity_id=t.id, after=_snapshot(t, src, dst))
    return t


def _reason(reason: str) -> str:
    reason = reason.strip()
    if not reason:
        raise OperationError("reason_required", "Indiquez le motif.")
    return reason


def reject_transfer(db: Session, actor: Membership, transfer_id: uuid.UUID, version: int, reason: str) -> Transfer:
    reason = _reason(reason)
    t, _, _ = _decide(db, actor, transfer_id, version, TransferStatus.SUBMITTED)
    t.status = TransferStatus.REJECTED
    t.reason = reason
    t.decided_by, t.decided_at = actor.user_id, _now()
    t.version += 1
    audit.record(db, "transfer.rejected", project_id=t.project_id, actor_id=actor.user_id, entity="transfer", entity_id=t.id, reason=reason)
    return t


def cancel_transfer(db: Session, actor: Membership, transfer_id: uuid.UUID, version: int, reason: str) -> Transfer:
    """Annulation d'un transfert validé : deux écritures inverses datées du jour, l'historique reste intact."""
    reason = _reason(reason)
    t, src, dst = _decide(db, actor, transfer_id, version, TransferStatus.VALIDATED)
    _entries(db, t, src, dst, reverse=True, on=max(date.today(), t.transfer_date))
    t.status = TransferStatus.CANCELLED
    t.reason = reason
    t.decided_by, t.decided_at = actor.user_id, _now()
    t.version += 1
    audit.record(db, "transfer.cancelled", project_id=t.project_id, actor_id=actor.user_id, entity="transfer", entity_id=t.id, reason=reason)
    return t


# ---------------------------------------------------------------- Journal de caisse

@dataclass
class LedgerLine:
    entry_id: uuid.UUID
    paid_on: date
    direction: Direction
    amount: Decimal
    balance: Decimal  # solde après l'écriture
    kind: str  # SALE, PURCHASE, TRANSFER, TRANSFER_CANCEL
    label: str
    operation_id: uuid.UUID | None = None
    transfer_id: uuid.UUID | None = None


@dataclass
class Ledger:
    account: TreasuryAccount
    date_from: date | None
    date_to: date
    opening: Decimal  # solde au début de la période (veille de date_from)
    closing: Decimal
    total_in: Decimal = ZERO
    total_out: Decimal = ZERO
    lines: list[LedgerLine] = field(default_factory=list)


def _signed(direction: Direction, amount: Decimal) -> Decimal:
    return amount if direction == Direction.IN else -amount


def ledger(db: Session, project_id: uuid.UUID, account_id: uuid.UUID, date_from: date | None, date_to: date) -> Ledger:
    acc = _account(db, account_id, project_id, "Compte")
    opening = acc.opening_balance
    if date_from:
        before = db.execute(
            select(CashEntry.direction, func.sum(CashEntry.amount))
            .where(CashEntry.account_id == acc.id, CashEntry.paid_on < date_from).group_by(CashEntry.direction)
        ).all()
        opening += sum((_signed(d, a) for d, a in before), ZERO)
    q = (
        select(CashEntry, Operation, Transfer)
        .outerjoin(Operation, CashEntry.operation_id == Operation.id)
        .outerjoin(Transfer, CashEntry.transfer_id == Transfer.id)
        .where(CashEntry.account_id == acc.id, CashEntry.paid_on <= date_to)
        .order_by(CashEntry.paid_on, CashEntry.created_at, CashEntry.id)
    )
    if date_from:
        q = q.where(CashEntry.paid_on >= date_from)
    names = {a.id: a.name for a in db.scalars(select(TreasuryAccount).where(TreasuryAccount.project_id == project_id)).all()}
    out = Ledger(account=acc, date_from=date_from, date_to=date_to, opening=opening, closing=opening)
    balance = opening
    for entry, op, tr in db.execute(q).all():
        balance += _signed(entry.direction, entry.amount)
        if entry.direction == Direction.IN:
            out.total_in += entry.amount
        else:
            out.total_out += entry.amount
        if op is not None:
            kind = op.type.value
            what = "Vente" if op.type == OperationType.SALE else "Achat"
            detail = op.counterparty or op.category or (op.lines[0].label if op.lines else "")
            label = f"{what} · {detail}" if detail else what
        else:
            outgoing = tr.from_account_id == acc.id
            original = Direction.OUT if outgoing else Direction.IN
            other = names.get(tr.to_account_id if outgoing else tr.from_account_id, "?")
            label = f"Transfert vers {other}" if outgoing else f"Transfert depuis {other}"
            kind = "TRANSFER"
            if entry.direction != original:
                kind, label = "TRANSFER_CANCEL", f"Annulation · {label.lower()}"
        out.lines.append(LedgerLine(
            entry_id=entry.id, paid_on=entry.paid_on, direction=entry.direction, amount=entry.amount, balance=balance,
            kind=kind, label=label, operation_id=entry.operation_id, transfer_id=entry.transfer_id,
        ))
    out.closing = balance
    return out


# ---------------------------------------------------------------- Comptes des membres

@dataclass
class MemberTotals:
    funded: Decimal = ZERO  # achats payés personnellement (financeur)
    sales: Decimal = ZERO  # ventes réalisées (exécutant)
    purchases: Decimal = ZERO  # achats réalisés (exécutant)


@dataclass
class MemberAccount:
    participant: Participant
    by_currency: dict[Currency, MemberTotals]
    validated_count: int = 0
    pending_count: int = 0


PENDING = (OperationStatus.DRAFT, OperationStatus.SUBMITTED)


def member_accounts(db: Session, project_id: uuid.UUID, only: uuid.UUID | None = None) -> list[MemberAccount]:
    q = select(Participant).where(Participant.project_id == project_id).order_by(Participant.display_name)
    if only:
        q = q.where(Participant.id == only)
    people = db.scalars(q).all()
    ids = [p.id for p in people]
    result = {p.id: MemberAccount(participant=p, by_currency=defaultdict(MemberTotals)) for p in people}
    if not ids:
        return []
    ops = db.scalars(
        select(Operation).where(
            Operation.project_id == project_id, or_(Operation.funder_id.in_(ids), Operation.executor_id.in_(ids)),
            Operation.status.in_([OperationStatus.VALIDATED, *PENDING]),
        )
    ).all()
    for op in ops:
        for pid in {op.funder_id, op.executor_id} & set(ids):
            acc = result[pid]
            if op.status in PENDING:
                acc.pending_count += 1
                continue
            acc.validated_count += 1
            totals = acc.by_currency[op.currency]
            if op.funder_id == pid and op.type == OperationType.PURCHASE:
                totals.funded += op.total
            if op.executor_id == pid:
                if op.type == OperationType.SALE:
                    totals.sales += op.total
                else:
                    totals.purchases += op.total
    return [result[p.id] for p in people]


def member_operations(db: Session, project_id: uuid.UUID, participant_id: uuid.UUID) -> list[Operation]:
    return list(db.scalars(
        select(Operation).options(selectinload(Operation.lines), selectinload(Operation.attachments)).where(
            Operation.project_id == project_id,
            or_(Operation.funder_id == participant_id, Operation.executor_id == participant_id),
            Operation.status.in_([OperationStatus.VALIDATED, *PENDING]),
        ).order_by(Operation.op_date.desc(), Operation.created_at.desc()).limit(500)
    ).all())
