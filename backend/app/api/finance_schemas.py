import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, PlainSerializer

from app.models import Currency, OperationStatus, OperationType

# Les montants circulent en chaînes JSON ("1250.50") : jamais de nombre flottant.
Qty = Annotated[Decimal, Field(max_digits=20, decimal_places=6)]
Name = Annotated[str, Field(min_length=1, max_length=120)]


def _plain(d: Decimal) -> str:
    """'37.010000' -> '37.01', '5000.000000' -> '5000' (jamais de notation 1E+3)."""
    text = format(d, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


Num = Annotated[Decimal, PlainSerializer(_plain, return_type=str)]


class ProjectOut(BaseModel):
    id: uuid.UUID
    name: str
    cfa_currency: Currency | None
    currencies: list[Currency]


class ProjectSettingsIn(BaseModel):
    cfa_currency: Currency


class ActivityIn(BaseModel):
    name: Name


class ActivityOut(BaseModel):
    id: uuid.UUID
    name: str
    active: bool


class ProductIn(BaseModel):
    name: Name
    unit: Annotated[str, Field(min_length=1, max_length=20)]


class ProductOut(BaseModel):
    id: uuid.UUID
    name: str
    unit: str
    active: bool


class AccountIn(BaseModel):
    name: Name
    currency: Currency
    opening_balance: Qty = Decimal(0)
    opening_date: date


class AccountOut(BaseModel):
    id: uuid.UUID
    name: str
    currency: Currency
    opening_balance: Num
    opening_date: date
    balance: Num | None  # absent si l'utilisateur n'a pas le droit de voir la trésorerie
    active: bool


class ParticipantOut(BaseModel):
    id: uuid.UUID
    display_name: str


class LineIn(BaseModel):
    product_id: uuid.UUID | None = None
    label: Annotated[str, Field(max_length=200)] = ""
    quantity: Qty
    unit_price: Qty


class OperationIn(BaseModel):
    type: OperationType
    op_date: date
    paid_on: date | None = None
    account_id: uuid.UUID
    activity_id: uuid.UUID | None = None
    campaign_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    category: Annotated[str, Field(max_length=80)] | None = None
    counterparty: Annotated[str, Field(max_length=120)] | None = None
    note: Annotated[str, Field(max_length=1000)] | None = None
    executor_id: uuid.UUID | None = None
    funder_id: uuid.UUID | None = None
    lines: Annotated[list[LineIn], Field(min_length=1, max_length=100)]


class OperationCreateIn(OperationIn):
    id: uuid.UUID | None = None  # fourni par l'appareil pour éviter les doublons


class OperationUpdateIn(OperationIn):
    version: int


class VersionIn(BaseModel):
    version: int


class RejectIn(VersionIn):
    reason: Annotated[str, Field(min_length=1, max_length=500)]


class LineOut(BaseModel):
    id: uuid.UUID
    product_id: uuid.UUID | None
    label: str
    quantity: Num
    unit_price: Num
    amount: Num

    model_config = {"from_attributes": True}


class AttachmentOut(BaseModel):
    id: uuid.UUID
    filename: str
    content_type: str
    size: int
    created_at: datetime

    model_config = {"from_attributes": True}


class OperationOut(BaseModel):
    id: uuid.UUID
    type: OperationType
    status: OperationStatus
    version: int
    op_date: date
    paid_on: date
    account_id: uuid.UUID
    currency: Currency
    total: Num
    activity_id: uuid.UUID | None
    campaign_id: uuid.UUID | None
    location_id: uuid.UUID | None
    category: str | None
    counterparty: str | None
    note: str | None
    author_id: uuid.UUID
    executor_id: uuid.UUID | None
    funder_id: uuid.UUID | None
    submitted_at: datetime | None
    decided_by: uuid.UUID | None
    decided_at: datetime | None
    rejection_reason: str | None
    created_at: datetime
    lines: list[LineOut]
    attachments: list[AttachmentOut] = []

    model_config = {"from_attributes": True}
