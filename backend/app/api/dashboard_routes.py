import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import Context, require
from app.api.finance_schemas import Num
from app.db import get_db
from app.models import Action, Currency, Module, Project, Scope
from app.services import operations, reporting
from app.services.permissions import can

router = APIRouter(prefix="/api")


class FlowsOut(BaseModel):
    sales: Num
    purchases: Num
    net: Num


class ActivityFlowsOut(FlowsOut):
    activity_id: uuid.UUID | None
    name: str


class MonthFlowsOut(FlowsOut):
    month: str  # AAAA-MM


class CurrencyFlowsOut(FlowsOut):
    currency: Currency


class TreasuryOut(BaseModel):
    account_id: uuid.UUID
    name: str
    currency: Currency
    balance: Num
    converted: Num


class DashboardOut(BaseModel):
    currency: Currency
    date_from: date | None
    date_to: date
    totals: FlowsOut
    by_currency: list[CurrencyFlowsOut]
    by_activity: list[ActivityFlowsOut]
    by_month: list[MonthFlowsOut]
    treasury: list[TreasuryOut]
    treasury_total: Num
    pending_validation: int
    drafts: int
    rejected: int
    stock_value: Num | None
    low_stock_count: int | None


def _flows(f: reporting.Flows) -> dict:
    return {"sales": f.sales, "purchases": f.purchases, "net": f.net}


@router.get("/dashboard")
def dashboard(
    ctx: Context = Depends(require(Module.REPORTS, Action.READ)),
    db: Session = Depends(get_db),
    currency: Currency = Currency.EUR,
    date_from: Annotated[date | None, Query(alias="from")] = None,
    date_to: Annotated[date | None, Query(alias="to")] = None,
    activity_id: uuid.UUID | None = None,
) -> DashboardOut:
    m = ctx.membership
    project = db.get(Project, m.project_id)
    if currency not in operations.allowed_currencies(project):
        raise HTTPException(400, {"code": "currency_not_configured", "message": "Cette devise n'est pas configurée pour le projet."})
    date_to = date_to or date.today()
    if date_from and date_from > date_to:
        raise HTTPException(400, {"code": "invalid_period", "message": "La date de début doit précéder la date de fin."})

    d = reporting.build(
        db, m.project_id, currency=currency, date_from=date_from, date_to=date_to, activity_id=activity_id,
        include_stocks=can(m, Module.STOCKS, Action.READ, Scope.PROJECT),
    )
    return DashboardOut(
        currency=d.currency, date_from=d.date_from, date_to=d.date_to,
        totals=FlowsOut(**_flows(d.totals)),
        by_currency=[CurrencyFlowsOut(currency=c, **_flows(f)) for c, f in sorted(d.by_currency.items(), key=lambda x: x[0].value)],
        by_activity=[ActivityFlowsOut(activity_id=aid, name=name, **_flows(f)) for aid, name, f in d.by_activity],
        by_month=[MonthFlowsOut(month=mo, **_flows(f)) for mo, f in d.by_month],
        treasury=[TreasuryOut(account_id=a.id, name=a.name, currency=a.currency, balance=bal, converted=conv) for a, bal, conv in d.treasury],
        treasury_total=d.treasury_total,
        pending_validation=d.pending.get("SUBMITTED", 0), drafts=d.pending.get("DRAFT", 0), rejected=d.pending.get("REJECTED", 0),
        stock_value=d.stock_value, low_stock_count=d.low_stock_count,
    )
