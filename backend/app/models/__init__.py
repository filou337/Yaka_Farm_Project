"""Modèle de données : identité, droits et audit (cf. Architecture détaillée §6 et §8)."""

import enum
import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, Enum, ForeignKey, Integer, String, UniqueConstraint, func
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


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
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
    """Historique append-only : l'application n'écrit jamais d'UPDATE ni de DELETE ici."""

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
