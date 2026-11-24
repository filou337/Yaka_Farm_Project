"""Exports Excel / CSV des données autorisées (Cahier des charges §6 : permission EXPORT distincte de la lecture).

Règles :
- export du projet : droit REPORTS:EXPORT:PROJECT + droit de lecture du module concerné ;
- export de son propre compte : droit FINANCE:EXPORT:SELF (ou l'export du projet) ;
- chaque export est inscrit au journal d'audit (qui, quoi, quels filtres) ;
- réponses jamais mises en cache (données financières personnelles).
"""

import uuid
from datetime import date
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import Context, current_context
from app.db import get_db
from app.models import (
    Action, Activity, Campaign, Location, Membership, Module, Operation, OperationStatus, OperationType, Participant, Product, Scope,
    StockBalance, StockMovement, Transfer, TreasuryAccount,
)
from app.services import audit, exports, finance, stocks
from app.services.exports import Sheet
from app.services.operations import OperationError
from app.services.permissions import can

router = APIRouter(prefix="/api/exports")


class Format(str, Enum):
    xlsx = "xlsx"
    csv = "csv"


TYPE = {OperationType.SALE: "Vente", OperationType.PURCHASE: "Achat"}
STATUS = {"DRAFT": "Brouillon", "SUBMITTED": "À valider", "VALIDATED": "Validée", "REJECTED": "Refusée"}
TRANSFER_STATUS = {"SUBMITTED": "À valider", "VALIDATED": "Validé", "REJECTED": "Refusé", "CANCELLED": "Annulé"}
MOVE = {"PURCHASE": "Achat", "SALE": "Vente", "HARVEST": "Récolte", "LOSS": "Perte", "ADJUSTMENT": "Inventaire", "OPENING": "Stock de départ"}
LEDGER = {"SALE": "Vente", "PURCHASE": "Achat", "TRANSFER": "Transfert", "TRANSFER_CANCEL": "Annulation de transfert"}


def _forbidden():
    raise HTTPException(403, {"code": "forbidden", "message": "Vous n'avez pas le droit d'exporter ces données."})


def _need_project(ctx: Context, module: Module) -> None:
    m = ctx.membership
    if not (can(m, Module.REPORTS, Action.EXPORT, Scope.PROJECT) and can(m, module, Action.READ, Scope.PROJECT)):
        _forbidden()


def _send(db: Session, ctx: Context, kind: str, sheets: list[Sheet], fmt: Format, filters: dict) -> Response:
    audit.record(
        db, "export.downloaded", project_id=ctx.membership.project_id, actor_id=ctx.membership.user_id, entity="export", entity_id=kind,
        after={"format": fmt.value, "rows": sum(len(s.rows) for s in sheets), **{k: str(v) for k, v in filters.items() if v is not None}},
    )
    db.commit()
    stamp = date.today().isoformat()
    name = f"yakafarm_{kind}_{stamp}.{fmt.value}"
    body, media = (exports.to_xlsx(sheets), exports.XLSX_TYPE) if fmt == Format.xlsx else (exports.to_csv(sheets[0]), exports.CSV_TYPE)
    return Response(body, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


def _names(db: Session, model, project_id) -> dict:
    return {o.id: o.name for o in db.scalars(select(model).where(model.project_id == project_id)).all()}


def _people(db: Session, project_id) -> dict:
    return {p.id: p.display_name for p in db.scalars(select(Participant).where(Participant.project_id == project_id)).all()}


def _operation_sheets(db: Session, project_id, ops: list[Operation]) -> list[Sheet]:
    accounts = _names(db, TreasuryAccount, project_id)
    activities = _names(db, Activity, project_id)
    campaigns = _names(db, Campaign, project_id)
    locations = _names(db, Location, project_id)
    products = {p.id: p for p in db.scalars(select(Product).where(Product.project_id == project_id)).all()}
    people = _people(db, project_id)
    main = Sheet("Opérations", [
        "Date", "Type", "État", "Caisse", "Devise", "Total", "Date de règlement", "Activité", "Campagne", "Lieu", "Catégorie",
        "Client / fournisseur", "Payé par", "Réalisé par", "Note", "Motif du refus", "Référence",
    ])
    lines = Sheet("Lignes", ["Référence", "Date", "Type", "État", "Produit", "Libellé", "Quantité", "Unité", "Prix unitaire", "Montant", "Devise"])
    for op in ops:
        main.rows.append([
            op.op_date, TYPE[op.type], STATUS[op.status.value], accounts.get(op.account_id), op.currency.value, op.total, op.paid_on,
            activities.get(op.activity_id), campaigns.get(op.campaign_id), locations.get(op.location_id), op.category, op.counterparty,
            people.get(op.funder_id), people.get(op.executor_id), op.note, op.rejection_reason, str(op.id),
        ])
        for line in op.lines:
            product = products.get(line.product_id)
            lines.rows.append([
                str(op.id), op.op_date, TYPE[op.type], STATUS[op.status.value], product.name if product else None, line.label,
                line.quantity, product.unit if product else None, line.unit_price, line.amount, op.currency.value,
            ])
    return [main, lines]


# ---------------------------------------------------------------- Opérations

@router.get("/operations")
def export_operations(
    ctx: Context = Depends(current_context), db: Session = Depends(get_db), format: Format = Format.xlsx,
    type: OperationType | None = None, status: OperationStatus | None = None, activity_id: uuid.UUID | None = None,
    campaign_id: uuid.UUID | None = None,
    date_from: Annotated[date | None, Query(alias="from")] = None, date_to: Annotated[date | None, Query(alias="to")] = None,
) -> Response:
    _need_project(ctx, Module.OPERATIONS)
    pid = ctx.membership.project_id
    q = select(Operation).where(Operation.project_id == pid).options(selectinload(Operation.lines))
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
    ops = list(db.scalars(q.order_by(Operation.op_date, Operation.created_at)).all())
    filters = {"type": type and type.value, "status": status and status.value, "activity_id": activity_id, "campaign_id": campaign_id, "from": date_from, "to": date_to}
    return _send(db, ctx, "operations", _operation_sheets(db, pid, ops), format, filters)


# ---------------------------------------------------------------- Finances

@router.get("/ledger/{account_id}")
def export_ledger(
    account_id: uuid.UUID, ctx: Context = Depends(current_context), db: Session = Depends(get_db), format: Format = Format.xlsx,
    date_from: Annotated[date | None, Query(alias="from")] = None, date_to: Annotated[date | None, Query(alias="to")] = None,
) -> Response:
    _need_project(ctx, Module.FINANCE)
    try:
        led = finance.ledger(db, ctx.membership.project_id, account_id, date_from, date_to or date.today())
    except OperationError as e:
        raise HTTPException(e.status, {"code": e.code, "message": e.message})
    cur = led.account.currency.value
    sheet = Sheet(f"Journal {led.account.name}", ["Date", "Nature", "Libellé", f"Entrée ({cur})", f"Sortie ({cur})", f"Solde ({cur})", "Référence"])
    sheet.rows.append([led.date_from, "Solde d'ouverture", "", None, None, led.opening, ""])
    for line in led.lines:
        sheet.rows.append([
            line.paid_on, LEDGER[line.kind], line.label, line.amount if line.direction.value == "IN" else None,
            line.amount if line.direction.value == "OUT" else None, line.balance, str(line.operation_id or line.transfer_id),
        ])
    sheet.rows.append([led.date_to, "Solde de clôture", "", led.total_in, led.total_out, led.closing, ""])
    return _send(db, ctx, "journal_caisse", [sheet], format, {"account_id": account_id, "from": date_from, "to": date_to})


@router.get("/transfers")
def export_transfers(ctx: Context = Depends(current_context), db: Session = Depends(get_db), format: Format = Format.xlsx) -> Response:
    _need_project(ctx, Module.FINANCE)
    pid = ctx.membership.project_id
    accounts = {a.id: a for a in db.scalars(select(TreasuryAccount).where(TreasuryAccount.project_id == pid)).all()}
    sheet = Sheet("Transferts", ["Date", "Depuis", "Vers", "Montant envoyé", "Devise envoyée", "Montant reçu", "Devise reçue", "État", "Note", "Motif", "Référence"])
    for t in db.scalars(select(Transfer).where(Transfer.project_id == pid).order_by(Transfer.transfer_date, Transfer.created_at)).all():
        src, dst = accounts[t.from_account_id], accounts[t.to_account_id]
        sheet.rows.append([
            t.transfer_date, src.name, dst.name, t.amount_sent, src.currency.value, t.amount_received, dst.currency.value,
            TRANSFER_STATUS[t.status.value], t.note, t.reason, str(t.id),
        ])
    return _send(db, ctx, "transferts", [sheet], format, {})


@router.get("/members")
def export_member_accounts(ctx: Context = Depends(current_context), db: Session = Depends(get_db), format: Format = Format.xlsx) -> Response:
    _need_project(ctx, Module.FINANCE)
    sheet = Sheet("Comptes des membres", ["Membre", "Devise", "A payé personnellement", "Ventes réalisées", "Achats réalisés", "Opérations validées", "En attente"])
    for acc in finance.member_accounts(db, ctx.membership.project_id):
        if not acc.by_currency:
            sheet.rows.append([acc.participant.display_name, None, None, None, None, acc.validated_count, acc.pending_count])
        for cur, t in sorted(acc.by_currency.items()):
            sheet.rows.append([acc.participant.display_name, cur.value, t.funded, t.sales, t.purchases, acc.validated_count, acc.pending_count])
    return _send(db, ctx, "comptes_membres", [sheet], format, {})


@router.get("/members/{participant_id}")
def export_member_operations(participant_id: uuid.UUID, ctx: Context = Depends(current_context), db: Session = Depends(get_db), format: Format = Format.xlsx) -> Response:
    """Export d'un compte : le sien avec FINANCE:EXPORT:SELF, n'importe lequel avec l'export du projet."""
    m = ctx.membership
    project_wide = can(m, Module.REPORTS, Action.EXPORT, Scope.PROJECT) and can(m, Module.FINANCE, Action.READ, Scope.PROJECT)
    own = participant_id == m.participant_id and can(m, Module.FINANCE, Action.EXPORT, Scope.SELF)
    if not (project_wide or own):
        _forbidden()
    person = db.get(Participant, participant_id)
    if person is None or person.project_id != m.project_id:
        raise HTTPException(404, {"code": "not_found", "message": "Compte introuvable."})
    ops = finance.member_operations(db, m.project_id, participant_id)
    sheets = _operation_sheets(db, m.project_id, ops)
    sheets[0].title = f"Compte {person.display_name}"
    return _send(db, ctx, "compte_membre", sheets, format, {"participant_id": participant_id})


# ---------------------------------------------------------------- Stocks

@router.get("/stocks")
def export_stocks(ctx: Context = Depends(current_context), db: Session = Depends(get_db), format: Format = Format.xlsx) -> Response:
    _need_project(ctx, Module.STOCKS)
    pid = ctx.membership.project_id
    products = {p.id: p for p in db.scalars(select(Product).where(Product.project_id == pid)).all()}
    locations = _names(db, Location, pid)
    authors = {
        m.user_id: m.participant.display_name
        for m in db.scalars(select(Membership).where(Membership.project_id == pid).options(selectinload(Membership.participant))).all()
    }
    balances = Sheet("Soldes", ["Produit", "Unité", "Lieu", "Quantité", "Valeur (EUR)", "Coût moyen unitaire (EUR)"])
    rows = db.scalars(select(StockBalance).where(StockBalance.project_id == pid, StockBalance.quantity > 0)).all()
    for b in sorted(rows, key=lambda b: (products[b.product_id].name.lower(), locations[b.location_id].lower())):
        balances.rows.append([products[b.product_id].name, products[b.product_id].unit, locations[b.location_id], b.quantity, b.value, stocks.unit_cost(b)])
    moves = Sheet("Mouvements", ["Date", "Nature", "Sens", "Produit", "Unité", "Lieu", "Quantité", "Valeur (EUR)", "Motif", "Saisi par"])
    for mv in db.scalars(select(StockMovement).where(StockMovement.project_id == pid).order_by(StockMovement.mov_date, StockMovement.created_at)).all():
        p = products[mv.product_id]
        moves.rows.append([
            mv.mov_date, MOVE.get(mv.kind.value, mv.kind.value), "Entrée" if mv.direction.value == "IN" else "Sortie", p.name, p.unit,
            locations[mv.location_id], mv.quantity, mv.value, mv.reason, authors.get(mv.author_id),
        ])
    return _send(db, ctx, "stocks", [balances, moves], format, {})
