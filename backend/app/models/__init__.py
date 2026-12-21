"""Modèle de données : identité, droits et audit (cf. Architecture détaillée §6 et §8)."""

import enum
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON, CheckConstraint, Date, DateTime, Enum, ForeignKey, Index, Integer, LargeBinary, Numeric, String, UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def _uuid() -> uuid.UUID:
    return uuid.uuid4()


class Profile(str, enum.Enum):
    PRINCIPAL_ADMIN = "PRINCIPAL_ADMIN"  # Jordan : tous les droits, seul à accorder les droits admin
    ADMIN = "ADMIN"  # administrateur délégué : droits choisis par Jordan
    ACCOUNTANT = "ACCOUNTANT"  # comptable : finances de tous, pas d'administration
    MEMBER = "MEMBER"  # utilisateur : ses propres apports et investissements


class Module(str, enum.Enum):
    ACCESS = "ACCESS"  # comptes et autorisations
    FINANCE = "FINANCE"  # comptes et finances, apports, investissements
    OPERATIONS = "OPERATIONS"  # achats, ventes, dépenses
    STOCKS = "STOCKS"
    IMPORTS = "IMPORTS"
    REPORTS = "REPORTS"


class Action(str, enum.Enum):
    READ = "READ"
    WRITE = "WRITE"
    VALIDATE = "VALIDATE"
    EXPORT = "EXPORT"
    SHARE = "SHARE"


class Scope(str, enum.Enum):
    SELF = "SELF"  # ses propres données (participant rattaché)
    PROJECT = "PROJECT"  # toutes les données du projet


class Effect(str, enum.Enum):
    ALLOW = "ALLOW"
    DENY = "DENY"


class Currency(str, enum.Enum):
    EUR = "EUR"
    XOF = "XOF"  # franc CFA d'Afrique de l'Ouest (UEMOA)
    XAF = "XAF"  # franc CFA d'Afrique centrale (CEMAC)


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
    # Code CFA exact du pays ; tant qu'il est vide, seules les opérations en EUR sont possibles.
    cfa_currency: Mapped[Currency | None] = mapped_column(Enum(Currency, name="currency"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # toujours normalisé en minuscules
    password_hash: Mapped[str | None] = mapped_column(String(255))  # vide tant que non activé
    active: Mapped[bool] = mapped_column(default=False)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    activation_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    activation_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Demande d'inscription en attente de validation par l'administrateur (vide une fois acceptée).
    signup_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Participant(Base):
    """Personne financière ; peut exister sans compte de connexion."""

    __tablename__ = "participants"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    display_name: Mapped[str] = mapped_column(String(120))
    external_ref: Mapped[str | None] = mapped_column(String(120))


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (UniqueConstraint("user_id", "project_id"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    participant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participants.id"), unique=True)
    profile: Mapped[Profile] = mapped_column(Enum(Profile, name="profile"))
    acl_version: Mapped[int] = mapped_column(Integer, default=1)

    user: Mapped[User] = relationship()
    participant: Mapped[Participant] = relationship()
    grants: Mapped[list["PermissionGrant"]] = relationship(
        back_populates="membership", cascade="all, delete-orphan"
    )


class PermissionGrant(Base):
    __tablename__ = "permission_grants"
    __table_args__ = (UniqueConstraint("membership_id", "module", "action", "scope", "effect"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    membership_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("memberships.id", ondelete="CASCADE"), index=True)
    module: Mapped[Module] = mapped_column(Enum(Module, name="module"))
    action: Mapped[Action] = mapped_column(Enum(Action, name="action"))
    scope: Mapped[Scope] = mapped_column(Enum(Scope, name="scope"))
    effect: Mapped[Effect] = mapped_column(Enum(Effect, name="effect"), default=Effect.ALLOW)
    granted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    membership: Mapped[Membership] = relationship(back_populates="grants")


class UserSession(Base):
    __tablename__ = "sessions"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)  # SHA-256 du jeton, jamais le jeton
    csrf_hash: Mapped[str] = mapped_column(String(64))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    personal_device: Mapped[bool] = mapped_column(default=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AuditEvent(Base):
    """Historique append-only : pas d'UPDATE ni de DELETE, sauf effacement RGPD et purge des connexions après 12 mois."""

    __tablename__ = "audit_events"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("projects.id"), index=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(80))
    entity: Mapped[str | None] = mapped_column(String(80))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    reason: Mapped[str | None] = mapped_column(String(500))
    before: Mapped[dict | None] = mapped_column(JSON)
    after: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


# ---------------------------------------------------------------------------
# Référentiels et opérations financières (Architecture §6 et §7)
# ---------------------------------------------------------------------------

AMOUNT = Numeric(20, 6)


class Activity(Base):
    __tablename__ = "activities"
    __table_args__ = (UniqueConstraint("project_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    active: Mapped[bool] = mapped_column(default=True)


class CampaignStatus(str, enum.Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


class Campaign(Base):
    """Campagne agricole : une période de production d'une activité (ex. saison des pluies 2026).

    Ouverte, son résultat est provisoire ; clôturée, elle est protégée (aucune nouvelle opération,
    aucune récolte) et ne se rouvre qu'avec un motif (Architecture §7).
    """

    __tablename__ = "campaigns"
    __table_args__ = (
        UniqueConstraint("activity_id", "name"),
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="ck_campaign_dates"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    activity_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("activities.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[CampaignStatus] = mapped_column(Enum(CampaignStatus, name="campaign_status"), default=CampaignStatus.OPEN)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("project_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    unit: Mapped[str] = mapped_column(String(20))  # kg, sac, litre, pièce…
    alert_threshold: Mapped[Decimal | None] = mapped_column(AMOUNT)  # alerte si le stock total passe dessous
    active: Mapped[bool] = mapped_column(default=True)


class TreasuryAccount(Base):
    """Caisse ou compte. Un compte ne mélange jamais les devises."""

    __tablename__ = "treasury_accounts"
    __table_args__ = (UniqueConstraint("project_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    currency: Mapped[Currency] = mapped_column(Enum(Currency, name="currency"))
    opening_balance: Mapped[Decimal] = mapped_column(AMOUNT, default=Decimal(0))
    opening_date: Mapped[date] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(default=True)


class OperationType(str, enum.Enum):
    PURCHASE = "PURCHASE"  # achat ou dépense, payé comptant
    SALE = "SALE"  # vente, encaissée comptant


class OperationStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    SUBMITTED = "SUBMITTED"
    VALIDATED = "VALIDATED"
    REJECTED = "REJECTED"


class Direction(str, enum.Enum):
    IN = "IN"
    OUT = "OUT"


class Operation(Base):
    __tablename__ = "operations"
    __table_args__ = (
        CheckConstraint("total >= 0", name="ck_operation_total_positive"),
    )
    # L'identifiant peut être fourni par l'appareil : un renvoi après coupure ne crée pas de doublon.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    type: Mapped[OperationType] = mapped_column(Enum(OperationType, name="operation_type"))
    status: Mapped[OperationStatus] = mapped_column(Enum(OperationStatus, name="operation_status"), default=OperationStatus.DRAFT, index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)

    op_date: Mapped[date] = mapped_column(Date, index=True)  # date économique
    paid_on: Mapped[date] = mapped_column(Date)  # date du règlement (comptant : total)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("treasury_accounts.id"))
    currency: Mapped[Currency] = mapped_column(Enum(Currency, name="currency"))  # = devise du compte
    total: Mapped[Decimal] = mapped_column(AMOUNT)  # recalculé par le serveur

    activity_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("activities.id"), index=True)
    campaign_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("campaigns.id"), index=True)  # de la même activité
    # Lieu de stockage : sortie de stock pour une vente, entrée pour un achat de produit stocké.
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"))
    category: Mapped[str | None] = mapped_column(String(80))  # achats : semences, carburant, main-d'œuvre…
    counterparty: Mapped[str | None] = mapped_column(String(120))  # client ou fournisseur, facultatif
    note: Mapped[str | None] = mapped_column(String(1000))

    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))  # qui a saisi
    executor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("participants.id"))  # qui a réalisé
    funder_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("participants.id"))  # qui a payé (achats)

    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejection_reason: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    attachments: Mapped[list["Attachment"]] = relationship(order_by="Attachment.created_at", viewonly=True)
    lines: Mapped[list["OperationLine"]] = relationship(
        back_populates="operation", cascade="all, delete-orphan", order_by="OperationLine.position"
    )


class OperationLine(Base):
    __tablename__ = "operation_lines"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_line_quantity_positive"),
        CheckConstraint("unit_price >= 0", name="ck_line_price_positive"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    operation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("operations.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id"), index=True)
    label: Mapped[str] = mapped_column(String(200))
    quantity: Mapped[Decimal] = mapped_column(AMOUNT)
    unit_price: Mapped[Decimal] = mapped_column(AMOUNT)
    amount: Mapped[Decimal] = mapped_column(AMOUNT)  # recalculé par le serveur

    operation: Mapped[Operation] = relationship(back_populates="lines")


class Attachment(Base):
    """Justificatif d'une opération (photo de reçu, PDF). Fichier privé, nommé par un identifiant aléatoire."""

    __tablename__ = "attachments"
    __table_args__ = (CheckConstraint("size > 0", name="ck_attachment_size"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    operation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("operations.id"), index=True)
    storage_key: Mapped[str] = mapped_column(String(64), unique=True)  # identifiant aléatoire du fichier
    filename: Mapped[str] = mapped_column(String(200))  # nom d'origine, pour l'affichage seulement
    content_type: Mapped[str] = mapped_column(String(50))  # déterminé par le serveur, pas par le navigateur
    size: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    # Contenu du fichier, gardé dans la base (sauvegardé avec elle ; l'hébergeur n'a pas de disque durable).
    # Différé : chargé seulement quand on ouvre le justificatif, jamais dans les listes.
    data: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TransferStatus(str, enum.Enum):
    SUBMITTED = "SUBMITTED"  # à valider
    VALIDATED = "VALIDATED"
    REJECTED = "REJECTED"
    CANCELLED = "CANCELLED"  # validé puis annulé : écritures compensées, rien n'est effacé


class Transfer(Base):
    """Transfert interne entre deux caisses du projet : neutre dans les flux (ni vente ni achat).

    Devises différentes : montant reçu = montant envoyé à la parité fixe. Les frais éventuels sont un achat distinct.
    """

    __tablename__ = "transfers"
    __table_args__ = (
        CheckConstraint("from_account_id <> to_account_id", name="ck_transfer_distinct_accounts"),
        CheckConstraint("amount_sent > 0 AND amount_received > 0", name="ck_transfer_positive"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    status: Mapped[TransferStatus] = mapped_column(Enum(TransferStatus, name="transfer_status"), default=TransferStatus.SUBMITTED, index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    transfer_date: Mapped[date] = mapped_column(Date)
    from_account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("treasury_accounts.id"))
    to_account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("treasury_accounts.id"))
    amount_sent: Mapped[Decimal] = mapped_column(AMOUNT)  # devise du compte de départ
    amount_received: Mapped[Decimal] = mapped_column(AMOUNT)  # devise du compte d'arrivée, calculé par le serveur
    note: Mapped[str | None] = mapped_column(String(500))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reason: Mapped[str | None] = mapped_column(String(500))  # motif du refus ou de l'annulation
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CashEntry(Base):
    """Écriture de caisse : une par opération validée, ou deux par transfert (plus deux de compensation s'il est annulé)."""

    __tablename__ = "cash_entries"
    __table_args__ = (
        CheckConstraint("amount >= 0", name="ck_cash_amount_positive"),
        CheckConstraint("(operation_id IS NULL) <> (transfer_id IS NULL)", name="ck_cash_single_source"),
        UniqueConstraint("transfer_id", "account_id", "direction", name="uq_cash_transfer_effect"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    operation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("operations.id"), unique=True)
    transfer_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("transfers.id"), index=True)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("treasury_accounts.id"), index=True)
    direction: Mapped[Direction] = mapped_column(Enum(Direction, name="direction"))
    amount: Mapped[Decimal] = mapped_column(AMOUNT)
    paid_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------------------------------------------------------------------------
# Stocks (Architecture §6 et §7) — valorisation au coût unitaire moyen pondéré (CUMP)
# ---------------------------------------------------------------------------

UNIT_COST = Numeric(28, 10)  # précision supérieure pour les coûts unitaires

# Les valeurs de stock sont tenues dans une seule devise de référence : l'euro.
# Les montants en FCFA y sont convertis à la parité fixe (1 EUR = 655,957 FCFA).
STOCK_VALUATION_CURRENCY = Currency.EUR


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (UniqueConstraint("project_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    active: Mapped[bool] = mapped_column(default=True)


class MovementKind(str, enum.Enum):
    PURCHASE = "PURCHASE"  # entrée liée à un achat validé
    SALE = "SALE"  # sortie liée à une vente validée
    HARVEST = "HARVEST"  # entrée de récolte ou de production
    LOSS = "LOSS"  # perte, casse, péremption
    ADJUSTMENT = "ADJUSTMENT"  # écart d'inventaire (entrée ou sortie)
    OPENING = "OPENING"  # stock de départ (import initial)


class StockMovement(Base):
    """Mouvement immuable : on ne le modifie ni ne le supprime ; on corrige par un nouveau mouvement."""

    __tablename__ = "stock_movements"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_movement_quantity_positive"),
        CheckConstraint("value >= 0", name="ck_movement_value_positive"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"))
    location_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("locations.id"))
    kind: Mapped[MovementKind] = mapped_column(Enum(MovementKind, name="movement_kind"))
    direction: Mapped[Direction] = mapped_column(Enum(Direction, name="direction"))
    quantity: Mapped[Decimal] = mapped_column(AMOUNT)
    unit_cost: Mapped[Decimal] = mapped_column(UNIT_COST)  # en EUR
    value: Mapped[Decimal] = mapped_column(AMOUNT)  # en EUR
    # Un mouvement issu d'une ligne d'opération n'est jamais recréé (unicité).
    operation_line_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("operation_lines.id"), unique=True)
    campaign_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("campaigns.id"), index=True)  # récolte d'une campagne
    mov_date: Mapped[date] = mapped_column(Date)
    reason: Mapped[str | None] = mapped_column(String(500))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


Index("ix_stock_movements_product_location", StockMovement.product_id, StockMovement.location_id)


class StockBalance(Base):
    """Solde courant par produit et lieu ; ligne verrouillée avant toute consommation."""

    __tablename__ = "stock_balances"
    __table_args__ = (
        UniqueConstraint("product_id", "location_id"),
        CheckConstraint("quantity >= 0", name="ck_balance_no_negative_stock"),
        CheckConstraint("value >= 0", name="ck_balance_value_positive"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"))
    location_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("locations.id"))
    quantity: Mapped[Decimal] = mapped_column(AMOUNT, default=Decimal(0))
    value: Mapped[Decimal] = mapped_column(AMOUNT, default=Decimal(0))  # en EUR
    version: Mapped[int] = mapped_column(Integer, default=0)


# ---------------------------------------------------------------------------
# Imports initiaux Excel / CSV (Architecture §5 : lots, lignes de préparation)
# L'état de préparation est distinct des données publiées : rien n'est créé avant confirmation.
# ---------------------------------------------------------------------------


class ImportKind(str, enum.Enum):
    OPERATIONS = "OPERATIONS"  # historique d'achats et de ventes
    STOCK_OPENING = "STOCK_OPENING"  # stock de départ


class ImportStatus(str, enum.Enum):
    DRAFT = "DRAFT"  # fichier lu, correspondance en cours
    CONFIRMED = "CONFIRMED"  # lignes prêtes publiées
    CANCELLED = "CANCELLED"


class ImportRowStatus(str, enum.Enum):
    PENDING = "PENDING"  # pas encore contrôlée
    READY = "READY"
    ERROR = "ERROR"
    DUPLICATE = "DUPLICATE"
    IMPORTED = "IMPORTED"


class ImportBatch(Base):
    __tablename__ = "import_batches"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"), index=True)
    kind: Mapped[ImportKind] = mapped_column(Enum(ImportKind, name="import_kind"))
    status: Mapped[ImportStatus] = mapped_column(Enum(ImportStatus, name="import_status"), default=ImportStatus.DRAFT)
    filename: Mapped[str] = mapped_column(String(255))
    file_hash: Mapped[str] = mapped_column(String(64))  # SHA-256 du fichier d'origine
    headers: Mapped[list] = mapped_column(JSON)
    mapping: Mapped[dict | None] = mapped_column(JSON)  # champ -> nom de colonne
    defaults: Mapped[dict | None] = mapped_column(JSON)  # champ -> valeur fixe pour tout le fichier
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    rows: Mapped[list["ImportRow"]] = relationship(back_populates="batch", cascade="all, delete-orphan", order_by="ImportRow.line_no")


class ImportRow(Base):
    __tablename__ = "import_rows"
    __table_args__ = (UniqueConstraint("batch_id", "line_no"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    batch_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), index=True)
    line_no: Mapped[int] = mapped_column(Integer)  # numéro de ligne dans le fichier (en-tête = 1)
    raw: Mapped[dict] = mapped_column(JSON)  # valeurs d'origine, par en-tête
    status: Mapped[ImportRowStatus] = mapped_column(Enum(ImportRowStatus, name="import_row_status"), default=ImportRowStatus.PENDING)
    errors: Mapped[list | None] = mapped_column(JSON)
    row_hash: Mapped[str | None] = mapped_column(String(64), index=True)  # détection des doublons
    entity_id: Mapped[uuid.UUID | None] = mapped_column()  # opération ou mouvement créé

    batch: Mapped[ImportBatch] = relationship(back_populates="rows")


class AuthAttempt(Base):
    """Tentatives de connexion / d'activation par adresse IP (limitation anti-force brute, partagée entre processus)."""

    __tablename__ = "auth_attempts"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    ip: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


Index("ix_auth_attempts_ip_kind_created", AuthAttempt.ip, AuthAttempt.kind, AuthAttempt.created_at)
