"""Indicateurs du tableau de bord, calculés à partir des seules données validées.

Pas de second registre financier : tout est recalculé depuis les opérations, écritures de caisse
et soldes de stock (Architecture §5, module Reporting).
- Les flux de la période (ventes, achats) sont distincts de la trésorerie à une date.
- Les montants sont convertis dans la devise d'affichage à la parité fixe EUR/FCFA.
- Le « solde des opérations » d'une activité = ventes - achats ; ce n'est pas un résultat
  comptable (variation de stock, amortissements et apports non pris en compte).
"""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Activity, CashEntry, Currency, Direction, Operation, OperationStatus, OperationType, Product, StockBalance,
    TreasuryAccount,
)
from app.services import money

ZERO = Decimal(0)


@dataclass
class Flows:
    sales: Decimal = ZERO
    purchases: Decimal = ZERO

    @property
    def net(self) -> Decimal:
        return self.sales - self.purchases


@dataclass
class Dashboard:
    currency: Currency
    date_from: date | None
    date_to: date
    totals: Flows
    by_currency: dict[Currency, Flows]
    by_activity: list[tuple[uuid.UUID | None, str, Flows]]
    by_month: list[tuple[str, Flows]]
    treasury: list[tuple[TreasuryAccount, Decimal, Decimal]]  # compte, solde (devise du compte), solde converti
    treasury_total: Decimal
    pending: dict[str, int] = field(default_factory=dict)
    stock_value: Decimal | None = None
    low_stock_count: int | None = None


def _convert(amount: Decimal, source: Currency, target: Currency) -> Decimal:
    if source == target:
        return amount
    if source != Currency.EUR and target != Currency.EUR:
        # XOF et XAF ont la même parité : 1 XOF = 1 XAF en valeur, mais on ne mélange pas les deux.
        return money.round_amount(amount, target)
    return money.convert(amount, source, target)


def build(
    db: Session,
    project_id: uuid.UUID,
    *,
    currency: Currency,
    date_from: date | None,
    date_to: date,
    activity_id: uuid.UUID | None,
    include_stocks: bool,
) -> Dashboard:
    # ---- flux validés de la période, groupés par type, devise, activité et mois
    q = (
        select(
            Operation.type, Operation.currency, Operation.activity_id,
            func.to_char(Operation.op_date, "YYYY-MM").label("month"), func.sum(Operation.total),
        )
        .where(Operation.project_id == project_id, Operation.status == OperationStatus.VALIDATED, Operation.op_date <= date_to)
        .group_by(Operation.type, Operation.currency, Operation.activity_id, "month")
    )
    if date_from:
        q = q.where(Operation.op_date >= date_from)
    if activity_id:
        q = q.where(Operation.activity_id == activity_id)

    totals = Flows()
    by_currency: dict[Currency, Flows] = defaultdict(Flows)
    by_activity: dict[uuid.UUID | None, Flows] = defaultdict(Flows)
    by_month: dict[str, Flows] = defaultdict(Flows)
    for op_type, cur, act, month, amount in db.execute(q).all():
        converted = _convert(amount, cur, currency)
        attr = "sales" if op_type == OperationType.SALE else "purchases"
        for bucket, raw in ((totals, converted), (by_currency[cur], amount), (by_activity[act], converted), (by_month[month], converted)):
            setattr(bucket, attr, getattr(bucket, attr) + raw)

    names = {a.id: a.name for a in db.scalars(select(Activity).where(Activity.project_id == project_id)).all()}
    activities = sorted(
        ((aid, names.get(aid, "Non affectée") if aid else "Non affectée", f) for aid, f in by_activity.items()),
        key=lambda x: (x[0] is None, -(x[2].sales + x[2].purchases)),
    )

    # ---- trésorerie à la date de fin (indépendante du filtre d'activité et de la date de début)
    moves = defaultdict(lambda: ZERO)
    rows = db.execute(
        select(CashEntry.account_id, CashEntry.direction, func.sum(CashEntry.amount))
        .where(CashEntry.project_id == project_id, CashEntry.paid_on <= date_to)
        .group_by(CashEntry.account_id, CashEntry.direction)
    ).all()
    for acc_id, direction, amount in rows:
        moves[acc_id] += amount if direction == Direction.IN else -amount
    treasury = []
    treasury_total = ZERO
    for acc in db.scalars(select(TreasuryAccount).where(TreasuryAccount.project_id == project_id).order_by(TreasuryAccount.name)).all():
        if acc.opening_date > date_to:
            continue
        bal = acc.opening_balance + moves[acc.id]
        conv = _convert(bal, acc.currency, currency)
        treasury.append((acc, bal, conv))
        treasury_total += conv

    # ---- opérations en attente
    pending_rows = db.execute(
        select(Operation.status, func.count())
        .where(Operation.project_id == project_id, Operation.status.in_([OperationStatus.SUBMITTED, OperationStatus.DRAFT, OperationStatus.REJECTED]))
        .group_by(Operation.status)
    ).all()
    pending = {s.value: n for s, n in pending_rows}

    dash = Dashboard(
        currency=currency, date_from=date_from, date_to=date_to, totals=totals, by_currency=dict(by_currency),
        by_activity=activities, by_month=sorted(by_month.items()), treasury=treasury, treasury_total=treasury_total,
        pending=pending,
    )

    # ---- stocks (seulement si l'utilisateur y a droit)
    if include_stocks:
        balances = db.scalars(select(StockBalance).where(StockBalance.project_id == project_id)).all()
        value_eur = sum((b.value for b in balances), ZERO)
        dash.stock_value = _convert(money.round_amount(value_eur, Currency.EUR), Currency.EUR, currency)
        qty: dict[uuid.UUID, Decimal] = defaultdict(lambda: ZERO)
        for b in balances:
            qty[b.product_id] += b.quantity
        products = db.scalars(select(Product).where(Product.project_id == project_id, Product.alert_threshold.is_not(None))).all()
        dash.low_stock_count = sum(1 for p in products if qty[p.id] < p.alert_threshold)
    return dash
