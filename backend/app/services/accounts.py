"""Comptes : création par un administrateur ou demande d'inscription validée par lui, activation, connexion, sessions."""

import hmac
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, selectinload

from app.core import security
from app.core.config import settings
from app.models import Action, AuditEvent, Effect, Membership, Module, Participant, PermissionGrant, Profile, Project, Scope, User, UserSession
from app.services import audit
from app.services.permissions import DEFAULT_GRANTS, default_grants


class AccountError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _now() -> datetime:
    return datetime.now(UTC)


def _check_password(password: str) -> None:
    if len(password) < security.MIN_PASSWORD_LENGTH:
        raise AccountError("weak_password", f"Le mot de passe doit contenir au moins {security.MIN_PASSWORD_LENGTH} caractères.")


@dataclass
class CreatedMember:
    membership: Membership
    activation_token: str


def create_member(
    db: Session, *, project: Project, email: str, display_name: str, profile: Profile, actor: Membership | None
) -> CreatedMember:
    """Crée un compte inactif et renvoie le jeton d'activation à transmettre au titulaire."""
    if profile == Profile.PRINCIPAL_ADMIN and actor is not None:
        raise AccountError("forbidden_profile", "Le profil administrateur principal ne peut pas être attribué ici.")
    if profile == Profile.ADMIN and actor is not None and actor.profile != Profile.PRINCIPAL_ADMIN:
        raise AccountError("forbidden_profile", "Seul l'administrateur principal peut créer un administrateur.")

    email = security.normalize_email(email)
    if "@" not in email or len(email) > 254:
        raise AccountError("invalid_email", "Adresse e-mail invalide.")
    if db.scalar(select(User).where(User.email == email)):
        raise AccountError("email_taken", "Un compte existe déjà avec cette adresse.")

    token = security.new_token()
    user = User(
        email=email,
        activation_token_hash=security.token_hash(token),
        activation_expires_at=_now() + timedelta(hours=settings.activation_hours),
    )
    participant = Participant(project_id=project.id, display_name=display_name.strip())
    membership = Membership(user=user, participant=participant, project_id=project.id, profile=profile)
    actor_user_id = actor.user_id if actor else None
    for grant in default_grants(profile):
        grant.granted_by = actor_user_id
        membership.grants.append(grant)
    db.add(membership)
    db.flush()
    audit.record(
        db, "member.created", project_id=project.id, actor_id=actor_user_id, entity="user", entity_id=user.id,
        after={"email": email, "display_name": participant.display_name, "profile": profile.value},
    )
    return CreatedMember(membership=membership, activation_token=token)


def activate(db: Session, *, token: str, password: str) -> User:
    _check_password(password)
    user = db.scalar(select(User).where(User.activation_token_hash == security.token_hash(token)))
    if user is None or user.activation_expires_at is None or user.activation_expires_at < _now():
        raise AccountError("invalid_token", "Lien d'activation invalide ou expiré. Demandez-en un nouveau à l'administrateur.")
    user.password_hash = security.hash_password(password)
    user.active = True
    user.failed_logins = 0
    user.locked_until = None
    user.activation_token_hash = None
    user.activation_expires_at = None
    _revoke_sessions(db, user.id)  # réinitialisation : les appareils restés connectés sont coupés
    audit.record(db, "user.activated", actor_id=user.id, entity="user", entity_id=user.id)
    return user


RESET_COOLDOWN = timedelta(minutes=5)


def request_password_reset(db: Session, *, email: str) -> str | None:
    """Mot de passe oublié : renvoie un jeton à envoyer par e-mail, ou None (compte absent, inactif, ou demande trop récente).

    L'appelant répond toujours la même chose. Le compte reste actif et l'ancien mot de passe marche
    jusqu'à l'utilisation du lien : un inconnu qui tape l'adresse ne bloque personne.
    """
    user = db.scalar(select(User).where(User.email == security.normalize_email(email)))
    if user is None or not user.active or user.password_hash is None:
        return None
    now = _now()
    ttl = timedelta(minutes=settings.reset_minutes)
    if user.activation_expires_at and user.activation_expires_at - ttl > now - RESET_COOLDOWN:
        return None  # pas plus d'un e-mail toutes les 5 minutes par compte
    token = security.new_token()
    user.activation_token_hash = security.token_hash(token)
    user.activation_expires_at = now + ttl
    audit.record(db, "password.reset_requested", actor_id=user.id, entity="user", entity_id=user.id)
    return token


@dataclass
class OpenedSession:
    token: str
    csrf: str
    session: UserSession


def login(db: Session, *, email: str, password: str, personal_device: bool) -> OpenedSession:
    email = security.normalize_email(email)
    user = db.scalar(select(User).where(User.email == email))
    if user and user.locked_until and user.locked_until > _now():
        raise AccountError("locked", "Trop de tentatives. Réessayez dans quelques minutes.")
    ok = security.verify_password(user.password_hash if user else None, password)
    if user and ok and user.signup_requested_at is not None:
        raise AccountError("pending", "Votre demande d'inscription attend la validation de l'administrateur.")
    if not user or not ok or not user.active:
        if user:
            user.failed_logins += 1
            if user.failed_logins >= settings.max_failed_logins:
                user.locked_until = _now() + timedelta(minutes=settings.lockout_minutes)
                user.failed_logins = 0
            audit.record(db, "login.failed", actor_id=user.id, entity="user", entity_id=user.id)
        raise AccountError("bad_credentials", "Adresse e-mail ou mot de passe incorrect.")

    user.failed_logins = 0
    user.locked_until = None
    token, csrf = security.new_token(), security.new_token()
    session = UserSession(
        token_hash=security.token_hash(token),
        csrf_hash=security.token_hash(csrf),
        user_id=user.id,
        personal_device=personal_device,
        expires_at=_now() + timedelta(hours=settings.session_hours),
    )
    db.add(session)
    audit.record(db, "login.succeeded", actor_id=user.id, entity="user", entity_id=user.id)
    purge_connection_logs(db)
    return OpenedSession(token=token, csrf=csrf, session=session)


# Journal des connexions : sécurité seulement (jamais affiché dans l'appli), gardé 12 mois (recommandation CNIL : 6 mois à 1 an).
CONNECTION_EVENTS = ("login.succeeded", "login.failed", "logout", "password.change_failed", "password.reset_requested")
CONNECTION_LOG_DAYS = 365


def purge_connection_logs(db: Session) -> None:
    now = _now()
    db.execute(delete(AuditEvent).where(
        AuditEvent.action.in_(CONNECTION_EVENTS), AuditEvent.created_at < now - timedelta(days=CONNECTION_LOG_DAYS)
    ))
    db.execute(delete(UserSession).where(UserSession.expires_at < now - timedelta(days=1)))  # sessions finies : inutiles


def session_from_token(db: Session, token: str) -> UserSession | None:
    session = db.scalar(select(UserSession).where(UserSession.token_hash == security.token_hash(token)))
    if session is None or session.revoked_at is not None or session.expires_at < _now():
        return None
    return session


def logout(db: Session, session: UserSession) -> None:
    session.revoked_at = _now()
    audit.record(db, "logout", actor_id=session.user_id, entity="session", entity_id=session.id)


def membership_for(db: Session, user_id) -> Membership | None:
    # V1 : un seul projet par utilisateur.
    return db.scalar(
        select(Membership)
        .where(Membership.user_id == user_id)
        .options(selectinload(Membership.grants), selectinload(Membership.user), selectinload(Membership.participant))
    )


# ---------------------------------------------------------------- inscription publique, validée par un administrateur

SIGNUP_RETENTION_DAYS = 30  # demande sans réponse effacée ensuite (RGPD art. 5 : limitation de la conservation)
MAX_PENDING_SIGNUPS = 50  # protège la base gratuite (0,5 Go) contre un remplissage par des robots


def _redact_audit(db: Session, user_id) -> None:
    for event in db.scalars(select(AuditEvent).where(AuditEvent.entity == "user", AuditEvent.entity_id == str(user_id))):
        if isinstance(event.after, dict) and {"email", "display_name"} & set(event.after):
            event.after = {**event.after, **{k: "[anonymisé]" for k in ("email", "display_name") if k in event.after}}


def _delete_signup(db: Session, membership: Membership) -> None:
    """Une demande refusée ou expirée ne laisse aucune donnée personnelle : compte, nom et e-mail effacés."""
    user, participant = membership.user, membership.participant
    _redact_audit(db, user.id)
    # Ex. échec de connexion pendant l'attente : l'événement reste, sans lien vers le compte effacé.
    db.execute(update(AuditEvent).where(AuditEvent.actor_id == user.id).values(actor_id=None))
    db.delete(membership)
    db.flush()
    db.delete(participant)
    db.delete(user)
    db.flush()


def purge_stale_signups(db: Session) -> None:
    limit = _now() - timedelta(days=SIGNUP_RETENTION_DAYS)
    stale = db.scalars(
        select(Membership).join(User, Membership.user_id == User.id).where(User.signup_requested_at < limit)
        .options(selectinload(Membership.user), selectinload(Membership.participant))
    ).all()
    for membership in stale:
        _delete_signup(db, membership)


def register(db: Session, *, email: str, display_name: str, password: str, admin_code: str = "") -> bool:
    """Demande d'inscription publique : compte inactif, profil Utilisateur (ses seules données) une fois accepté.

    Ne révèle jamais si l'adresse a déjà un compte : même réponse et même durée (hachage toujours calculé).
    Avec le code administrateur (settings.admin_code), le compte est créé tout de suite en administrateur principal : renvoie True.
    shortcut: le code marche tant qu'il est dans Render ; le retirer une fois Jordan et le développeur inscrits.
    """
    _check_password(password)
    name = display_name.strip()
    if not name or len(name) > 120:
        raise AccountError("invalid_name", "Indiquez votre nom (120 caractères au plus).")
    password_hash = security.hash_password(password)
    project = db.scalar(select(Project))
    if admin_code:
        expected = settings.admin_code
        if len(expected) < 12 or not hmac.compare_digest(admin_code.encode(), expected.encode()):
            raise AccountError("bad_admin_code", "Code administrateur incorrect.")
        if project is None:
            m = bootstrap(db, project_name="Yaka Farm", email=email, display_name=name, password=password)
        elif db.scalar(select(User).where(User.email == security.normalize_email(email))):
            return False  # compte existant jamais repris, même avec le code
        else:
            m = create_member(db, project=project, email=email, display_name=name, profile=Profile.PRINCIPAL_ADMIN, actor=None).membership
            u = m.user
            u.password_hash = password_hash
            u.active = True
            u.activation_token_hash = None
            u.activation_expires_at = None
        audit.record(db, "member.principal_admin_by_code", project_id=m.project_id, actor_id=m.user_id, entity="user", entity_id=m.user_id)
        return True
    if project is None:
        raise AccountError("not_ready", "Les inscriptions ne sont pas encore ouvertes.")
    purge_stale_signups(db)
    if db.scalar(select(User).where(User.email == security.normalize_email(email))):
        return False
    if db.scalar(select(func.count()).select_from(User).where(User.signup_requested_at.is_not(None))) >= MAX_PENDING_SIGNUPS:
        raise AccountError("signups_full", "Trop de demandes sont en attente. Réessayez plus tard.")
    created = create_member(db, project=project, email=email, display_name=name, profile=Profile.MEMBER, actor=None)
    user = created.membership.user
    user.password_hash = password_hash
    user.activation_token_hash = None  # pas de lien d'activation : le mot de passe est choisi à l'inscription
    user.activation_expires_at = None
    user.signup_requested_at = _now()
    audit.record(db, "member.signup_requested", project_id=project.id, entity="user", entity_id=user.id)
    return False


def change_password(db: Session, session: UserSession, *, current: str, new: str) -> None:
    """Le titulaire change son mot de passe ; ses autres sessions (autres appareils) sont coupées."""
    user = db.get(User, session.user_id)
    if not security.verify_password(user.password_hash, current):
        audit.record(db, "password.change_failed", actor_id=user.id, entity="user", entity_id=user.id)
        raise AccountError("bad_password", "Mot de passe actuel incorrect.")
    _check_password(new)
    user.password_hash = security.hash_password(new)
    for other in db.scalars(select(UserSession).where(
        UserSession.user_id == user.id, UserSession.revoked_at.is_(None), UserSession.id != session.id,
    )):
        other.revoked_at = _now()
    audit.record(db, "password.changed", actor_id=user.id, entity="user", entity_id=user.id)


def bootstrap(db: Session, *, project_name: str, email: str, display_name: str, password: str) -> Membership:
    """Crée le projet et l'administrateur principal. Refuse si un projet existe déjà."""
    if db.scalar(select(Project)):
        raise AccountError("already_bootstrapped", "Le projet est déjà initialisé.")
    _check_password(password)
    project = Project(name=project_name)
    db.add(project)
    db.flush()
    created = create_member(db, project=project, email=email, display_name=display_name, profile=Profile.PRINCIPAL_ADMIN, actor=None)
    activate(db, token=created.activation_token, password=password)
    return created.membership


# ---------------------------------------------------------------- gestion des comptes par un administrateur

def _target(db: Session, actor: Membership, user_id, *, signup: bool = False) -> Membership:
    """Contrôles communs : même projet, pas soi-même, administrateur principal protégé.

    Une demande d'inscription en attente ne se gère qu'avec accepter / refuser (signup=True), et inversement.
    """
    target = db.scalar(
        select(Membership).where(Membership.user_id == user_id, Membership.project_id == actor.project_id)
        .options(selectinload(Membership.user), selectinload(Membership.participant))
    )
    if target is None:
        raise AccountError("not_found", "Membre introuvable.")
    if target.user_id == actor.user_id:
        raise AccountError("self", "Vous ne pouvez pas faire cette action sur votre propre compte.")
    if target.profile == Profile.PRINCIPAL_ADMIN:
        raise AccountError("protected", "Le compte de l'administrateur principal est protégé.")
    if target.profile == Profile.ADMIN and actor.profile != Profile.PRINCIPAL_ADMIN:
        raise AccountError("forbidden_profile", "Seul l'administrateur principal gère les administrateurs.")
    if signup and target.user.signup_requested_at is None:
        raise AccountError("not_pending", "Ce compte n'est pas une demande d'inscription en attente.")
    if not signup and target.user.signup_requested_at is not None:
        raise AccountError("pending", "Acceptez ou refusez d'abord cette demande d'inscription.")
    return target


def approve_signup(db: Session, actor: Membership, user_id, profile: Profile) -> Membership:
    """Accepte une demande : le compte s'ouvre avec les droits par défaut du profil choisi (Utilisateur : ses seules données)."""
    target = _target(db, actor, user_id, signup=True)
    if profile == Profile.PRINCIPAL_ADMIN or (profile == Profile.ADMIN and actor.profile != Profile.PRINCIPAL_ADMIN):
        raise AccountError("forbidden_profile", "Ce profil ne peut pas être attribué ici.")
    target.profile = profile
    target.grants.clear()
    db.flush()
    for grant in default_grants(profile):
        grant.granted_by = actor.user_id
        target.grants.append(grant)
    target.acl_version += 1
    target.user.active = True
    target.user.signup_requested_at = None
    audit.record(db, "member.signup_approved", project_id=actor.project_id, actor_id=actor.user_id, entity="user",
                 entity_id=target.user_id, after={"profile": profile.value})
    return target


def reject_signup(db: Session, actor: Membership, user_id) -> None:
    target = _target(db, actor, user_id, signup=True)
    _delete_signup(db, target)
    audit.record(db, "member.signup_rejected", project_id=actor.project_id, actor_id=actor.user_id, entity="user", entity_id=user_id)


def _revoke_sessions(db: Session, user_id) -> None:
    for session in db.scalars(select(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))):
        session.revoked_at = _now()


def deactivate(db: Session, actor: Membership, user_id) -> Membership:
    """Coupe l'accès immédiatement : compte inactif et toutes ses sessions révoquées. Les données restent."""
    target = _target(db, actor, user_id)
    target.user.active = False
    target.user.activation_token_hash = None  # un lien « mot de passe oublié » ne doit pas le réactiver
    target.user.activation_expires_at = None
    target.acl_version += 1
    _revoke_sessions(db, target.user_id)
    audit.record(db, "member.deactivated", project_id=actor.project_id, actor_id=actor.user_id, entity="user", entity_id=target.user_id)
    return target


def reactivate(db: Session, actor: Membership, user_id) -> Membership:
    target = _target(db, actor, user_id)
    if target.user.password_hash is None:
        raise AccountError("no_password", "Ce compte n'a pas de mot de passe : envoyez-lui un nouveau lien d'activation.")
    target.user.active = True
    target.user.failed_logins = 0
    target.user.locked_until = None
    audit.record(db, "member.reactivated", project_id=actor.project_id, actor_id=actor.user_id, entity="user", entity_id=target.user_id)
    return target


def new_activation_link(db: Session, actor: Membership, user_id) -> tuple[Membership, str]:
    """Mot de passe oublié ou lien expiré : nouveau lien à usage unique ; l'ancien mot de passe ne marche plus."""
    target = _target(db, actor, user_id)
    token = security.new_token()
    user = target.user
    user.password_hash = None
    user.active = False
    user.failed_logins = 0
    user.locked_until = None
    user.activation_token_hash = security.token_hash(token)
    user.activation_expires_at = _now() + timedelta(hours=settings.activation_hours)
    _revoke_sessions(db, user.id)
    audit.record(db, "member.activation_link", project_id=actor.project_id, actor_id=actor.user_id, entity="user", entity_id=user.id)
    return target, token


ANONYMOUS_NAME = "Ancien membre"


def anonymize(db: Session, actor: Membership, user_id) -> Membership:
    """Droit à l'effacement (RGPD) : irréversible, réservé à l'administrateur principal.

    Supprime l'e-mail, le mot de passe, les sessions et les droits ; le nom devient « Ancien membre ».
    Les opérations restent (historique des comptes du projet), rattachées à ce nom anonyme.
    Seule exception au principe « journal d'audit sans UPDATE » : on efface l'e-mail et le nom
    recopiés dans l'événement de création du compte, obligation légale.
    """
    if actor.profile != Profile.PRINCIPAL_ADMIN:
        raise AccountError("forbidden_profile", "Seul l'administrateur principal peut anonymiser un compte.")
    target = _target(db, actor, user_id)
    user = target.user
    if user.email.endswith("@anonyme.invalid"):
        raise AccountError("already_anonymized", "Ce compte est déjà anonymisé.")
    user.email = f"{user.id.hex}@anonyme.invalid"  # unique, jamais une vraie adresse (domaine réservé .invalid)
    user.password_hash = None
    user.active = False
    user.failed_logins = 0
    user.locked_until = None
    user.activation_token_hash = None
    user.activation_expires_at = None
    _revoke_sessions(db, user.id)
    target.participant.display_name = ANONYMOUS_NAME
    target.participant.external_ref = None
    target.grants.clear()
    target.acl_version += 1
    _redact_audit(db, user.id)
    audit.record(db, "member.anonymized", project_id=actor.project_id, actor_id=actor.user_id, entity="user", entity_id=user.id)
    return target


# ---------------------------------------------------------------- droits délégués par Jordan

# « Les siennes » n'a de sens que pour ses propres opérations et son propre compte.
SELF_MODULES = {Module.OPERATIONS, Module.FINANCE}


@dataclass
class GrantInput:
    module: Module
    action: Action
    scope: Scope
    effect: Effect = Effect.ALLOW


def _grant_key(g) -> str:
    return f"{g.module.value}:{g.action.value}:{g.scope.value}:{g.effect.value}"


def set_grants(db: Session, actor: Membership, user_id, acl_version: int, grants: list[GrantInput]) -> Membership:
    """Remplace tous les droits d'un membre. Réservé à l'administrateur principal ; effet immédiat."""
    if actor.profile != Profile.PRINCIPAL_ADMIN:
        raise AccountError("forbidden_profile", "Seul l'administrateur principal modifie les droits.")
    target = _target(db, actor, user_id)
    if target.acl_version != acl_version:
        raise AccountError("stale_version", "Ces droits ont été modifiés entre-temps. Rechargez la page.")
    # Un seul réglage par case (module, action) : « tout le projet » englobe « les siennes » ;
    # une autorisation et un refus sur la même case sont contradictoires.
    cells: dict[tuple[Module, Action], GrantInput] = {}
    for g in grants:
        prev = cells.get((g.module, g.action))
        if prev is not None:
            if prev.effect != g.effect:
                raise AccountError("duplicate_grant", "Un seul réglage par module et par action.")
            if prev.scope == Scope.PROJECT:
                continue
        cells[(g.module, g.action)] = g
    grants = list(cells.values())
    for g in grants:
        if g.scope == Scope.SELF and g.module not in SELF_MODULES:
            raise AccountError("invalid_scope", "« Les siennes » ne s'applique qu'aux opérations et aux finances.")
        if g.effect == Effect.DENY and g.scope != Scope.PROJECT:
            raise AccountError("invalid_scope", "Un refus s'applique à tout le projet.")
        if g.module == Module.ACCESS and g.effect == Effect.ALLOW and g.action != Action.READ and target.profile != Profile.ADMIN:
            raise AccountError("invalid_scope", "Seul un administrateur délégué peut gérer les comptes.")
    before = sorted(_grant_key(g) for g in target.grants)
    target.grants.clear()
    db.flush()
    for g in grants:
        target.grants.append(PermissionGrant(module=g.module, action=g.action, scope=g.scope, effect=g.effect, granted_by=actor.user_id))
    target.acl_version += 1
    after = sorted(_grant_key(g) for g in grants)
    audit.record(db, "member.permissions_changed", project_id=actor.project_id, actor_id=actor.user_id, entity="user", entity_id=target.user_id,
                 before={"grants": before}, after={"grants": after})
    return target


def profile_defaults(profile: Profile) -> list[GrantInput]:
    return [GrantInput(module=m, action=a, scope=s) for m, a, s in DEFAULT_GRANTS[profile]]
