"""Campagnes agricoles et résultat par activité / campagne.

Droits :
- lister les campagnes (pour la saisie) : comme les activités, lecture des opérations ;
- créer ou modifier : écriture des opérations sur tout le projet (comme une activité) ;
- clôturer ou rouvrir : droit de validation des opérations ; la réouverture exige un motif ;
- résultats : lecture des rapports sur tout le projet.
"""

import uuid
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import Context, require
from app.api.finance_schemas import Name, Num
from app.db import get_db
from app.models import Action, Campaign, CampaignStatus, Currency, Module, Scope
from app.services import campaigns

router = APIRouter(prefix="/api")


class CampaignIn(BaseModel):
    activity_id: uuid.UUID
    name: Name
    start_date: date
    end_date: date | None = None


class CampaignUpdateIn(BaseModel):
    version: int
    name: Name
    start_date: date
    end_date: date | None = None


class VersionIn(BaseModel):
    version: int


class ReopenIn(VersionIn):
    reason: Annotated[str, Field(min_length=1, max_length=500)]


class CampaignOut(BaseModel):
    id: uuid.UUID
    activity_id: uuid.UUID
    name: str
    start_date: date
    end_date: date | None
    status: CampaignStatus
    closed_at: datetime | None
    version: int

    model_config = {"from_attributes": True}


class ResultOut(BaseModel):
    sales: Num
    costs: Num
    net: Num
    operations: int


class HarvestOut(BaseModel):
    product_id: uuid.UUID
    name: str
    unit: str
    quantity: Num


class CampaignResultOut(BaseModel):
    campaign: CampaignOut
    result: ResultOut
    provisional: bool
    harvests: list[HarvestOut]
    unit_cost: Num | None
    unit_cost_note: str | None


class ActivityResultOut(BaseModel):
    activity_id: uuid.UUID | None
    name: str
    active: bool
    total: ResultOut
    outside_campaigns: ResultOut
    campaigns: list[CampaignResultOut]


class ResultsOut(BaseModel):
    currency: Currency
    activities: list[ActivityResultOut]


def _error(db: Session, e: campaigns.CampaignError):
    db.rollback()
    raise HTTPException(e.status, {"code": e.code, "message": e.message})


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, {"code": "duplicate", "message": "Une campagne de cette activité porte déjà ce nom."})


def _result(r: campaigns.Result) -> ResultOut:
    return ResultOut(sales=r.sales, costs=r.costs, net=r.net, operations=r.operations)


@router.get("/campaigns")
def list_campaigns(ctx: Context = Depends(require(Module.OPERATIONS, Action.READ, Scope.SELF)), db: Session = Depends(get_db)) -> list[CampaignOut]:
    rows = db.scalars(
        select(Campaign).where(Campaign.project_id == ctx.membership.project_id).order_by(Campaign.start_date.desc(), Campaign.name)
    ).all()
    return [CampaignOut.model_validate(c) for c in rows]


@router.post("/campaigns", status_code=201)
def create_campaign(body: CampaignIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE)), db: Session = Depends(get_db)) -> CampaignOut:
    try:
        c = campaigns.create(db, ctx.membership, body.activity_id, body.name, body.start_date, body.end_date)
    except campaigns.CampaignError as e:
        _error(db, e)
    _commit(db)
    return CampaignOut.model_validate(c)


@router.put("/campaigns/{campaign_id}")
def update_campaign(campaign_id: uuid.UUID, body: CampaignUpdateIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.WRITE)), db: Session = Depends(get_db)) -> CampaignOut:
    try:
        c = campaigns.update(db, ctx.membership, campaign_id, body.version, body.name, body.start_date, body.end_date)
    except campaigns.CampaignError as e:
        _error(db, e)
    _commit(db)
    return CampaignOut.model_validate(c)


@router.post("/campaigns/{campaign_id}/close")
def close_campaign(campaign_id: uuid.UUID, body: VersionIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.VALIDATE)), db: Session = Depends(get_db)) -> CampaignOut:
    try:
        c = campaigns.close(db, ctx.membership, campaign_id, body.version)
    except campaigns.CampaignError as e:
        _error(db, e)
    db.commit()
    return CampaignOut.model_validate(c)


@router.post("/campaigns/{campaign_id}/reopen")
def reopen_campaign(campaign_id: uuid.UUID, body: ReopenIn, ctx: Context = Depends(require(Module.OPERATIONS, Action.VALIDATE)), db: Session = Depends(get_db)) -> CampaignOut:
    try:
        c = campaigns.reopen(db, ctx.membership, campaign_id, body.version, body.reason)
    except campaigns.CampaignError as e:
        _error(db, e)
    db.commit()
    return CampaignOut.model_validate(c)


@router.get("/results")
def get_results(currency: Currency = Currency.EUR, ctx: Context = Depends(require(Module.REPORTS, Action.READ)), db: Session = Depends(get_db)) -> ResultsOut:
    data = campaigns.results(db, ctx.membership.project_id, currency)
    return ResultsOut(currency=currency, activities=[
        ActivityResultOut(
            activity_id=a.activity_id, name=a.name, active=a.active, total=_result(a.total), outside_campaigns=_result(a.outside_campaigns),
            campaigns=[
                CampaignResultOut(
                    campaign=CampaignOut.model_validate(c.campaign), result=_result(c.result),
                    provisional=c.campaign.status == CampaignStatus.OPEN,
                    harvests=[HarvestOut(product_id=h.product_id, name=h.name, unit=h.unit, quantity=h.quantity) for h in c.harvests],
                    unit_cost=c.unit_cost, unit_cost_note=c.unit_cost_note,
                )
                for c in a.campaigns
            ],
        )
        for a in data
    ])
