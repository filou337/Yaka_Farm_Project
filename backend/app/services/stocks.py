"""Stocks : mouvements immuables, soldes verrouillés, coût unitaire moyen pondéré (CUMP).

Règles (Architecture §7) :
- une entrée recalcule le CUMP : (valeur stock + valeur entrée) / (quantité stock + quantité entrée) ;
- une sortie prend le CUMP courant ; le dernier article sorti emporte toute la valeur restante ;
- aucun stock négatif : une sortie supérieure au disponible est refusée et rien n'est publié ;
- verrouillage des soldes toujours dans le même ordre (produit, lieu) pour éviter les interblocages.

Limite V1 : le CUMP suit l'ordre d'enregistrement, pas la date. Un mouvement antidaté
ne revalorise pas les sorties déjà passées.
"""

import uuid
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import (
    STOCK_VALUATION_CURRENCY, Currency, Direction, Location, MovementKind, Product, StockBalance, StockMovement,
)
from app.services import money

VALUE_Q = Decimal("0.000001")
COST_Q = Decimal("0.0000000001")


class StockError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


@dataclass
class MoveRequest:
    product_id: uuid.UUID
    location_id: uuid.UUID
    direction: Direction
    kind: MovementKind
    quantity: Decimal
    mov_date: date
    # Entrées seulement : valeur totale dans la devise indiquée (achat, récolte valorisée).
    value: Decimal | None = None
    currency: Currency = STOCK_VALUATION_CURRENCY
    operation_line_id: uuid.UUID | None = None
    reason: str | None = None


def to_valuation(amount: Decimal, currency: Currency) -> Decimal:
    """Convertit vers l'euro à la parité fixe, sans arrondi au centime (précision de stock)."""
    if currency == STOCK_VALUATION_CURRENCY:
        return amount
    return (amount / money.CFA_PER_EUR).quantize(VALUE_Q, rounding=ROUND_HALF_UP)


def unit_cost(balance: StockBalance) -> Decimal:
    if balance.quantity == 0:
        return Decimal(0)
    return (balance.value / balance.quantity).quantize(COST_Q, rounding=ROUND_HALF_UP)


def _check_refs(db: Session, project_id: uuid.UUID, product_id: uuid.UUID, location_id: uuid.UUID) -> Product:
    product = db.get(Product, product_id)
    if product is None or product.project_id != project_id:
        raise StockError("unknown_product", "Produit introuvable dans ce projet.")
    location = db.get(Location, location_id)
    if location is None or location.project_id != project_id:
        raise StockError("unknown_location", "Lieu de stockage introuvable dans ce projet.")
    if not location.active:
        raise StockError("inactive_location", "Ce lieu de stockage est archivé.")
    return product


def lock_balances(db: Session, project_id: uuid.UUID, keys: set[tuple[uuid.UUID, uuid.UUID]]) -> dict:
    """Verrouille (et crée au besoin) les soldes, toujours dans l'ordre (produit, lieu)."""
    out = {}
    for product_id, location_id in sorted(keys, key=lambda k: (str(k[0]), str(k[1]))):
        q = select(StockBalance).where(StockBalance.product_id == product_id, StockBalance.location_id == location_id).with_for_update()
        bal = db.scalar(q)
        if bal is None:
            # INSERT ... ON CONFLICT DO NOTHING puis relecture verrouillée : sûr en cas d'accès simultané.
            db.execute(
                insert(StockBalance)
                .values(id=uuid.uuid4(), project_id=project_id, product_id=product_id, location_id=location_id, quantity=0, value=0, version=0)
                .on_conflict_do_nothing(index_elements=["product_id", "location_id"])
            )
            bal = db.scalar(q)
        out[(product_id, location_id)] = bal
    return out


def apply_move(db: Session, project_id: uuid.UUID, author_id: uuid.UUID, req: MoveRequest, balance: StockBalance) -> StockMovement:
    """Applique un mouvement sur un solde déjà verrouillé. Lève StockError si le stock est insuffisant."""
    product = _check_refs(db, project_id, req.product_id, req.location_id)
    if req.quantity <= 0:
        raise StockError("invalid_quantity", "La quantité doit être positive.")
    if req.quantity >= money.MAX_AMOUNT or (req.value or 0) >= money.MAX_AMOUNT:
        raise StockError("too_large", "Quantité ou valeur démesurée.")
    if balance.quantity + req.quantity >= money.MAX_AMOUNT:
        raise StockError("too_large", "Le stock dépasserait la capacité maximale.")

    if req.direction == Direction.IN:
        value = to_valuation(req.value or Decimal(0), req.currency)
        if value < 0:
            raise StockError("invalid_value", "La valeur d'une entrée ne peut pas être négative.")
        balance.quantity += req.quantity
        balance.value += value
        cost = (value / req.quantity).quantize(COST_Q, rounding=ROUND_HALF_UP)
    else:
        if req.quantity > balance.quantity:
            raise StockError(
                "insufficient_stock",
                f"Stock insuffisant pour {product.name} : {_fmt(balance.quantity)} {product.unit} disponible(s), "
                f"{_fmt(req.quantity)} demandé(s).",
                409,
            )
        cost = unit_cost(balance)
        # La dernière sortie emporte toute la valeur : pas de reliquat d'arrondi.
        value = balance.value if req.quantity == balance.quantity else (cost * req.quantity).quantize(VALUE_Q, rounding=ROUND_HALF_UP)
        value = min(value, balance.value)
        balance.quantity -= req.quantity
        balance.value -= value

    balance.version += 1
    move = StockMovement(
        project_id=project_id, product_id=req.product_id, location_id=req.location_id, kind=req.kind,
        direction=req.direction, quantity=req.quantity, unit_cost=cost, value=value,
        operation_line_id=req.operation_line_id, mov_date=req.mov_date, reason=req.reason, author_id=author_id,
    )
    db.add(move)
    return move


def apply_moves(db: Session, project_id: uuid.UUID, author_id: uuid.UUID, reqs: list[MoveRequest]) -> list[StockMovement]:
    balances = lock_balances(db, project_id, {(r.product_id, r.location_id) for r in reqs})
    return [apply_move(db, project_id, author_id, r, balances[(r.product_id, r.location_id)]) for r in reqs]


def _fmt(d: Decimal) -> str:
    text = format(d, "f")
    return (text.rstrip("0").rstrip(".") if "." in text else text).replace(".", ",")
