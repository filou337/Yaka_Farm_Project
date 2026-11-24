"""Lieux de stockage, état des stocks et mouvements manuels (récolte, perte, inventaire).

Droits : refus par défaut pour les membres et le comptable tant que la règle n'est pas décidée
(Architecture §8) ; l'administrateur principal a tous les droits.
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import Context, current_context, require
from app.api.finance_schemas import Name, Num, Qty
from app.db import get_db
from app.models import (
    STOCK_VALUATION_CURRENCY, Action, Currency, Direction, Location, Module, MovementKind, Product, Scope,
    StockBalance, StockMovement,
)
from app.services import audit, campaigns, stocks
from app.services.permissions import can

router = APIRouter(prefix="/api")


# ---------------------------------------------------------------- schémas

class LocationIn(BaseModel):
    name: Name


class LocationOut(BaseModel):
    id: uuid.UUID
    name: str
    active: bool


class ThresholdIn(BaseModel):
    alert_threshold: Qty | None


class BalanceOut(BaseModel):
    product_id: uuid.UUID
    product_name: str
    unit: str
    location_id: uuid.UUID
    location_name: str
    quantity: Num
    value: Num  # en EUR
    unit_cost: Num  # CUMP en EUR


class ProductStockOut(BaseModel):
    product_id: uuid.UUID
    product_name: str
    unit: str
    quantity: Num
    value: Num
    alert_threshold: Num | None
    low: bool


class StockOut(BaseModel):
    valuation_currency: Currency
    balances: list[BalanceOut]
    products: list[ProductStockOut]


class MovementIn(BaseModel):
    id: uuid.UUID | None = None  # fourni par l'appareil : pas de doublon en cas de renvoi
    kind: Literal["HARVEST", "LOSS", "ADJUSTMENT"]
    product_id: uuid.UUID
    location_id: uuid.UUID
    mov_date: date
    quantity: Qty | None = None  # récolte et perte
    counted_quantity: Qty | None = None  # inventaire : quantité réellement comptée
    value: Qty | None = None  # récolte : valeur totale facultative
    campaign_id: uuid.UUID | None = None  # récolte : campagne d'origine (coût unitaire de production)
    currency: Currency = STOCK_VALUATION_CURRENCY
    reason: Annotated[str, Field(max_length=500)] | None = None


class MovementOut(BaseModel):
    id: uuid.UUID
    product_id: uuid.UUID
    location_id: uuid.UUID
    kind: MovementKind
    direction: Direction
    quantity: Num
    unit_cost: Num
    value: Num
    operation_line_id: uuid.UUID | None
    campaign_id: uuid.UUID | None
    mov_date: date
    reason: str | None
    author_id: uuid.UUID

    model_config = {"from_attributes": True}


def _error(db: Session, e: stocks.StockError):
    db.rollback()
    raise HTTPException(e.status, {"code": e.code, "message": e.message})


# ---------------------------------------------------------------- lieux

@router.get("/locations")
def list_locations(ctx: Context = Depends(current_context), db: Session = Depends(get_db)) -> list[LocationOut]:
    # Nécessaire aussi pour saisir une vente (choix du lieu de sortie).
    m = ctx.membership
    if not (can(m, Module.STOCKS, Action.READ, Scope.SELF) or can(m, Module.OPERATIONS, Action.READ, Scope.SELF)):
        raise HTTPException(403, {"code": "forbidden", "message": "Vous n'avez pas ce droit."})
    rows = db.scalars(select(Location).where(Location.project_id == m.project_id).order_by(Location.name)).all()
    return [LocationOut(id=l.id, name=l.name, active=l.active) for l in rows]


@router.post("/locations", status_code=201)
def create_location(body: LocationIn, ctx: Context = Depends(require(Module.STOCKS, Action.WRITE)), db: Session = Depends(get_db)) -> LocationOut:
    loc = Location(id=uuid.uuid4(), project_id=ctx.membership.project_id, name=body.name.strip(), active=True)
    db.add(loc)
    audit.record(db, "location.created", project_id=loc.project_id, actor_id=ctx.membership.user_id, entity="location", entity_id=loc.id, after={"name": loc.name})
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, {"code": "duplicate", "message": "Un lieu existe déjà avec ce nom."})
    return LocationOut(id=loc.id, name=loc.name, active=loc.active)


@router.patch("/products/{product_id}/threshold")
def set_threshold(product_id: uuid.UUID, body: ThresholdIn, ctx: Context = Depends(require(Module.STOCKS, Action.WRITE)), db: Session = Depends(get_db)) -> dict:
    product = db.get(Product, product_id)
    if product is None or product.project_id != ctx.membership.project_id:
        raise HTTPException(404, {"code": "not_found", "message": "Produit introuvable."})
    if body.alert_threshold is not None and body.alert_threshold < 0:
        raise HTTPException(400, {"code": "invalid_threshold", "message": "Le seuil ne peut pas être négatif."})
    before = str(product.alert_threshold) if product.alert_threshold is not None else None
    product.alert_threshold = body.alert_threshold
    audit.record(db, "product.threshold_set", project_id=product.project_id, actor_id=ctx.membership.user_id, entity="product", entity_id=product.id,
                 before={"alert_threshold": before}, after={"alert_threshold": str(body.alert_threshold) if body.alert_threshold is not None else None})
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- état des stocks

@router.get("/stocks")
def get_stocks(ctx: Context = Depends(require(Module.STOCKS, Action.READ)), db: Session = Depends(get_db)) -> StockOut:
    pid = ctx.membership.project_id
    products = {p.id: p for p in db.scalars(select(Product).where(Product.project_id == pid)).all()}
    locations = {l.id: l for l in db.scalars(select(Location).where(Location.project_id == pid)).all()}
    rows = db.scalars(select(StockBalance).where(StockBalance.project_id == pid)).all()

    balances = [
        BalanceOut(
            product_id=b.product_id, product_name=products[b.product_id].name, unit=products[b.product_id].unit,
            location_id=b.location_id, location_name=locations[b.location_id].name,
            quantity=b.quantity, value=b.value, unit_cost=stocks.unit_cost(b),
        )
        for b in rows if b.quantity > 0
    ]
    balances.sort(key=lambda b: (b.product_name.lower(), b.location_name.lower()))

    totals: dict[uuid.UUID, tuple[Decimal, Decimal]] = {}
    for b in rows:
        q, v = totals.get(b.product_id, (Decimal(0), Decimal(0)))
        totals[b.product_id] = (q + b.quantity, v + b.value)
    per_product = []
    for p in sorted(products.values(), key=lambda p: p.name.lower()):
        q, v = totals.get(p.id, (Decimal(0), Decimal(0)))
        if q == 0 and p.alert_threshold is None and p.id not in totals:
            continue
        per_product.append(ProductStockOut(
            product_id=p.id, product_name=p.name, unit=p.unit, quantity=q, value=v,
            alert_threshold=p.alert_threshold, low=p.alert_threshold is not None and q < p.alert_threshold,
        ))
    return StockOut(valuation_currency=STOCK_VALUATION_CURRENCY, balances=balances, products=per_product)


@router.get("/stock-movements")
def list_movements(
    ctx: Context = Depends(require(Module.STOCKS, Action.READ)),
    db: Session = Depends(get_db),
    product_id: uuid.UUID | None = None,
    location_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
) -> list[MovementOut]:
    q = select(StockMovement).where(StockMovement.project_id == ctx.membership.project_id)
    if product_id:
        q = q.where(StockMovement.product_id == product_id)
    if location_id:
        q = q.where(StockMovement.location_id == location_id)
    q = q.order_by(StockMovement.mov_date.desc(), StockMovement.created_at.desc()).limit(limit)
    return [MovementOut.model_validate(m) for m in db.scalars(q).all()]


@router.post("/stock-movements", status_code=201)
def create_movement(body: MovementIn, response: Response, ctx: Context = Depends(require(Module.STOCKS, Action.WRITE)), db: Session = Depends(get_db)) -> MovementOut:
    m = ctx.membership
    if body.id is not None:
        existing = db.get(StockMovement, body.id)
        if existing is not None:
            if existing.project_id != m.project_id or existing.author_id != m.user_id:
                raise HTTPException(409, {"code": "id_conflict", "message": "Identifiant de mouvement déjà utilisé."})
            response.status_code = 200
            return MovementOut.model_validate(existing)

    reason = (body.reason or "").strip() or None
    kind = MovementKind(body.kind)
    if kind in (MovementKind.LOSS, MovementKind.ADJUSTMENT) and not reason:
        raise HTTPException(400, {"code": "reason_required", "message": "Indiquez le motif (perte ou écart d'inventaire)."})
    if body.mov_date > date.today():
        raise HTTPException(400, {"code": "future_date", "message": "La date ne peut pas être dans le futur."})

    if body.campaign_id is not None:
        if kind != MovementKind.HARVEST:
            raise HTTPException(400, {"code": "campaign_harvest_only", "message": "Seule une récolte se rattache à une campagne."})
        try:
            campaigns.resolve(db, m.project_id, body.campaign_id, None, shared=True)
        except campaigns.CampaignError as e:
            db.rollback()
            raise HTTPException(e.status, {"code": e.code, "message": e.message})

    try:
        balance = stocks.lock_balances(db, m.project_id, {(body.product_id, body.location_id)})[(body.product_id, body.location_id)]
        if kind == MovementKind.ADJUSTMENT:
            if body.counted_quantity is None or body.counted_quantity < 0:
                raise stocks.StockError("invalid_quantity", "Indiquez la quantité comptée.")
            diff = body.counted_quantity - balance.quantity
            if diff == 0:
                raise stocks.StockError("no_difference", "La quantité comptée est égale au stock : aucun écart à enregistrer.")
            # Un écart positif entre au coût moyen courant (pas de création de valeur arbitraire).
            direction = Direction.IN if diff > 0 else Direction.OUT
            quantity = abs(diff)
            value = (stocks.unit_cost(balance) * quantity) if direction == Direction.IN else None
            currency = STOCK_VALUATION_CURRENCY
        else:
            if body.quantity is None:
                raise stocks.StockError("invalid_quantity", "Indiquez la quantité.")
            direction = Direction.IN if kind == MovementKind.HARVEST else Direction.OUT
            quantity = body.quantity
            value = body.value if kind == MovementKind.HARVEST else None
            currency = body.currency
        move = stocks.apply_move(db, m.project_id, m.user_id, stocks.MoveRequest(
            product_id=body.product_id, location_id=body.location_id, direction=direction, kind=kind,
            quantity=quantity, mov_date=body.mov_date, value=value, currency=currency, reason=reason,
        ), balance)
        move.campaign_id = body.campaign_id
        if body.id is not None:
            move.id = body.id
        db.flush()
    except stocks.StockError as e:
        _error(db, e)

    audit.record(db, "stock.movement", project_id=m.project_id, actor_id=m.user_id, entity="stock_movement", entity_id=move.id, reason=reason,
                 after={"kind": kind.value, "direction": direction.value, "quantity": str(quantity), "value": str(move.value),
                        "campaign_id": str(body.campaign_id) if body.campaign_id else None})
    db.commit()
    return MovementOut.model_validate(move)
