"""Campagnes agricoles et résultat par activité et par campagne (Cahier des charges, méthode de coût).

Règles :
- une campagne appartient à une activité ; une opération ou une récolte rattachée à une campagne
  porte forcément l'activité de cette campagne ;
- une campagne clôturée est protégée : aucune opération ni récolte ne peut y être ajoutée, soumise
  ou validée ; elle ne se rouvre qu'avec un motif, inscrit au journal d'audit ;
- la clôture est refusée tant que des opérations de la campagne sont en brouillon ou soumises ;
- le résultat d'une campagne ouverte est PROVISOIRE ;
- coût unitaire de production = achats validés de la campagne / quantité récoltée. Il n'est calculé
  que si un seul produit a été récolté : avec plusieurs produits, il faut une clé de répartition,
  qui reste à décider sur les données réelles (sinon « non calculable »).

Le résultat présenté est « ventes - achats » sur les opérations validées : ce n'est pas un résultat
comptable (variation de stock, amortissements et apports non pris en compte).
"""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Activity, Campaign, CampaignStatus, Currency, Membership, MovementKind, Operation, OperationStatus, OperationType,
    Product, StockMovement,
)
from app.services import audit, money

ZERO = Decimal(0)
UNIT_COST_Q = Decimal("0.0001")


class CampaignError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _snapshot(c: Campaign) -> dict:
    return {
        "name": c.name, "activity_id": str(c.activity_id), "status": c.status.value,
        "start_date": c.start_date.isoformat(), "end_date": c.end_date.isoformat() if c.end_date else None,
    }


def get(db: Session, project_id: uuid.UUID, campaign_id: uuid.UUID, *, lock: bool = False, shared: bool = False) -> Campaign:
    """lock : verrou exclusif (modifier, clôturer) ; shared : verrou partagé (saisir dans la campagne)."""
    q = select(Campaign).where(Campaign.id == campaign_id, Campaign.project_id == project_id)
    if lock or shared:
        q = q.with_for_update(read=not lock)
    c = db.scalar(q)
    if c is None:
        raise CampaignError("not_found", "Campagne introuvable dans ce projet.", 404)
    return c


def resolve(db: Session, project_id: uuid.UUID, campaign_id: uuid.UUID | None, activity_id: uuid.UUID | None, *, shared: bool = False) -> uuid.UUID | None:
    """Contrôle le rattachement à une campagne et renvoie l'activité à retenir.

    Sans campagne : l'activité saisie. Avec campagne : celle de la campagne (une autre est refusée).
    """
    if campaign_id is None:
        return activity_id
    c = get(db, project_id, campaign_id, shared=shared)
    if c.status != CampaignStatus.OPEN:
        raise CampaignError("campaign_closed", f"La campagne « {c.name} » est clôturée : elle n'accepte plus de saisie.", 409)
    if activity_id is not None and activity_id != c.activity_id:
        raise CampaignError("campaign_activity_mismatch", "Cette campagne appartient à une autre activité.")
    return c.activity_id


def _check_dates(start: date, end: date | None) -> None:
    if end is not None and end < start:
        raise CampaignError("invalid_dates", "La fin de la campagne ne peut pas précéder son début.")


def create(db: Session, actor: Membership, activity_id: uuid.UUID, name: str, start: date, end: date | None) -> Campaign:
    activity = db.get(Activity, activity_id)
    if activity is None or activity.project_id != actor.project_id:
        raise CampaignError("unknown_reference", "Activité introuvable dans ce projet.")
    if not activity.active:
        raise CampaignError("inactive_activity", "Cette activité est archivée.")
    _check_dates(start, end)
    c = Campaign(
        id=uuid.uuid4(), project_id=actor.project_id, activity_id=activity_id, name=name.strip(),
        start_date=start, end_date=end, status=CampaignStatus.OPEN, version=1,
    )
    db.add(c)
    audit.record(db, "campaign.created", project_id=actor.project_id, actor_id=actor.user_id, entity="campaign", entity_id=c.id, after=_snapshot(c))
    return c


def _check_version(c: Campaign, version: int) -> None:
    if c.version != version:
        raise CampaignError("version_conflict", "La campagne a été modifiée entre-temps. Rechargez la page.", 409)


def update(db: Session, actor: Membership, campaign_id: uuid.UUID, version: int, name: str, start: date, end: date | None) -> Campaign:
    c = get(db, actor.project_id, campaign_id, lock=True)
    _check_version(c, version)
    if c.status != CampaignStatus.OPEN:
        raise CampaignError("campaign_closed", "Une campagne clôturée ne se modifie pas. Rouvrez-la d'abord.", 409)
    _check_dates(start, end)
    before = _snapshot(c)
    c.name, c.start_date, c.end_date = name.strip(), start, end
    c.version += 1
    audit.record(db, "campaign.updated", project_id=actor.project_id, actor_id=actor.user_id, entity="campaign", entity_id=c.id, before=before, after=_snapshot(c))
    return c


def close(db: Session, actor: Membership, campaign_id: uuid.UUID, version: int) -> Campaign:
    c = get(db, actor.project_id, campaign_id, lock=True)
    _check_version(c, version)
    if c.status != CampaignStatus.OPEN:
        raise CampaignError("bad_status", "Cette campagne est déjà clôturée.", 409)
    pending = db.scalar(
        select(func.count()).select_from(Operation)
        .where(Operation.campaign_id == c.id, Operation.status.in_([OperationStatus.DRAFT, OperationStatus.SUBMITTED]))
    )
    if pending:
        raise CampaignError(
            "pending_operations",
            f"{pending} opération(s) de cette campagne sont encore en brouillon ou à valider : "
            "validez-les, refusez-les ou supprimez-les avant la clôture.",
            409,
        )
    before = _snapshot(c)
    today = date.today()
    if c.end_date is None:
        c.end_date = max(today, c.start_date)
    c.status = CampaignStatus.CLOSED
    c.closed_at = datetime.now(UTC)
    c.closed_by = actor.user_id
    c.version += 1
    audit.record(db, "campaign.closed", project_id=actor.project_id, actor_id=actor.user_id, entity="campaign", entity_id=c.id, before=before, after=_snapshot(c))
    return c


def reopen(db: Session, actor: Membership, campaign_id: uuid.UUID, version: int, reason: str) -> Campaign:
    reason = reason.strip()
    if not reason:
        raise CampaignError("reason_required", "Indiquez le motif de la réouverture.")
    c = get(db, actor.project_id, campaign_id, lock=True)
    _check_version(c, version)
    if c.status != CampaignStatus.CLOSED:
        raise CampaignError("bad_status", "Cette campagne est déjà ouverte.", 409)
    before = _snapshot(c)
    c.status = CampaignStatus.OPEN
    c.closed_at = None
    c.closed_by = None
    c.version += 1
    audit.record(db, "campaign.reopened", project_id=actor.project_id, actor_id=actor.user_id, entity="campaign", entity_id=c.id,
                 reason=reason, before=before, after=_snapshot(c))
    return c


# ---------------------------------------------------------------------------- résultats

@dataclass
class Harvest:
    product_id: uuid.UUID
    name: str
    unit: str
    quantity: Decimal


@dataclass
class Result:
    sales: Decimal = ZERO
    costs: Decimal = ZERO
    operations: int = 0

    @property
    def net(self) -> Decimal:
        return self.sales - self.costs


@dataclass
class CampaignResult:
    campaign: Campaign
    result: Result
    harvests: list[Harvest]
    unit_cost: Decimal | None  # coût de production par unité récoltée, dans la devise d'affichage
    unit_cost_note: str | None  # pourquoi il n'est pas calculé : "no_harvest" ou "several_products"


@dataclass
class ActivityResult:
    activity_id: uuid.UUID | None
    name: str
    active: bool
    total: Result
    outside_campaigns: Result  # opérations de l'activité rattachées à aucune campagne
    campaigns: list[CampaignResult] = field(default_factory=list)


def _convert(amount: Decimal, source: Currency, target: Currency) -> Decimal:
    if source == target:
        return amount
    if source != Currency.EUR and target != Currency.EUR:
        return money.round_amount(amount, target)  # XOF et XAF : même parité, pas de mélange en pratique
    return money.convert(amount, source, target)


def results(db: Session, project_id: uuid.UUID, currency: Currency) -> list[ActivityResult]:
    """Résultat de chaque activité et de chacune de ses campagnes, sur les seules opérations validées."""
    rows = db.execute(
        select(Operation.activity_id, Operation.campaign_id, Operation.type, Operation.currency, func.sum(Operation.total), func.count())
        .where(Operation.project_id == project_id, Operation.status == OperationStatus.VALIDATED)
        .group_by(Operation.activity_id, Operation.campaign_id, Operation.type, Operation.currency)
    ).all()
    by_activity: dict[uuid.UUID | None, Result] = defaultdict(Result)
    outside: dict[uuid.UUID | None, Result] = defaultdict(Result)
    by_campaign: dict[uuid.UUID, Result] = defaultdict(Result)
    for act_id, camp_id, op_type, cur, amount, count in rows:
        converted = _convert(amount, cur, currency)
        buckets = [by_activity[act_id], by_campaign[camp_id] if camp_id else outside[act_id]]
        for b in buckets:
            if op_type == OperationType.SALE:
                b.sales += converted
            else:
                b.costs += converted
            b.operations += count

    products = {p.id: p for p in db.scalars(select(Product).where(Product.project_id == project_id)).all()}
    harvests: dict[uuid.UUID, list[Harvest]] = defaultdict(list)
    for camp_id, product_id, qty in db.execute(
        select(StockMovement.campaign_id, StockMovement.product_id, func.sum(StockMovement.quantity))
        .where(StockMovement.project_id == project_id, StockMovement.kind == MovementKind.HARVEST, StockMovement.campaign_id.is_not(None))
        .group_by(StockMovement.campaign_id, StockMovement.product_id)
    ).all():
        p = products[product_id]
        harvests[camp_id].append(Harvest(product_id=p.id, name=p.name, unit=p.unit, quantity=qty))

    campaigns_by_activity: dict[uuid.UUID, list[CampaignResult]] = defaultdict(list)
    for c in db.scalars(select(Campaign).where(Campaign.project_id == project_id).order_by(Campaign.start_date.desc(), Campaign.name)).all():
        res = by_campaign[c.id]
        h = sorted(harvests[c.id], key=lambda x: x.name.lower())
        unit_cost, note = None, None
        if not h:
            note = "no_harvest"
        elif len(h) > 1:
            note = "several_products"
        else:
            unit_cost = (res.costs / h[0].quantity).quantize(UNIT_COST_Q, rounding=ROUND_HALF_UP)
        campaigns_by_activity[c.activity_id].append(CampaignResult(campaign=c, result=res, harvests=h, unit_cost=unit_cost, unit_cost_note=note))

    out = []
    for a in db.scalars(select(Activity).where(Activity.project_id == project_id).order_by(Activity.name)).all():
        out.append(ActivityResult(
            activity_id=a.id, name=a.name, active=a.active, total=by_activity[a.id], outside_campaigns=outside[a.id],
            campaigns=campaigns_by_activity[a.id],
        ))
    if None in by_activity:
        out.append(ActivityResult(activity_id=None, name="Non affectée", active=True, total=by_activity[None], outside_campaigns=by_activity[None]))
    return out
