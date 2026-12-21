import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import CSRF_COOKIE, SESSION_COOKIE, Context, current_context, require
from app.api.schemas import (
    ActivateIn, ApproveIn, ForgotIn, GrantIO, LoginIn, MeOut, MemberCreatedOut, MemberIn, MemberOut, PasswordChangeIn, PermissionsIn,
    PermissionsOut, RegisterIn,
)
from app.core import security
from app.core.config import settings
from app.db import get_db
from app.models import Action, Membership, Module, Profile, Project
from app.services import accounts, mail, ratelimit
from app.services.permissions import effective_permissions

router = APIRouter(prefix="/api")


def _fail(db: Session, err: accounts.AccountError, status: int = 400):
    # On valide quand même la transaction : compteur d'échecs et audit doivent être conservés.
    db.commit()
    raise HTTPException(status, {"code": err.code, "message": err.message})


def _me(db: Session, membership: Membership, personal_device: bool = False) -> MeOut:
    project = db.get(Project, membership.project_id)
    return MeOut(
        user_id=membership.user_id,
        email=membership.user.email,
        display_name=membership.participant.display_name,
        profile=membership.profile,
        project_id=project.id,
        project_name=project.name,
        permissions=effective_permissions(membership),
        personal_device=personal_device,
        offline_days=settings.offline_days,
    )


@router.get("/health")
def health() -> dict:
    return {"status": "ok"}


def _limit(db: Session, request: Request, kind: str) -> None:
    try:
        ratelimit.hit(db, request.client.host if request.client else "inconnue", kind)
    except ratelimit.RateLimited:
        raise HTTPException(429, {"code": "rate_limited", "message": "Trop de tentatives depuis cette connexion. Réessayez dans un quart d'heure."})


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)) -> MeOut:
    _limit(db, request, "login")
    try:
        opened = accounts.login(db, email=body.email, password=body.password, personal_device=body.personal_device)
    except accounts.AccountError as err:
        _fail(db, err, 423 if err.code == "locked" else 403 if err.code == "pending" else 401)
    db.commit()
    max_age = settings.session_hours * 3600
    response.set_cookie(SESSION_COOKIE, opened.token, max_age=max_age, httponly=True, secure=settings.cookie_secure, samesite="strict", path="/api")
    # Lisible par le JavaScript de la page (double soumission), mais inutile sans le cookie de session.
    response.set_cookie(CSRF_COOKIE, opened.csrf, max_age=max_age, httponly=False, secure=settings.cookie_secure, samesite="strict", path="/")
    return _me(db, accounts.membership_for(db, opened.session.user_id), opened.session.personal_device)


@router.post("/auth/logout", status_code=204)
def logout(response: Response, ctx: Context = Depends(current_context), db: Session = Depends(get_db)) -> None:
    accounts.logout(db, db.merge(ctx.session))
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/api")
    response.delete_cookie(CSRF_COOKIE, path="/")


@router.post("/auth/activate", status_code=204)
def activate(body: ActivateIn, request: Request, db: Session = Depends(get_db)) -> None:
    _limit(db, request, "activate")
    try:
        accounts.activate(db, token=body.token, password=body.password)
    except accounts.AccountError as err:
        _fail(db, err)
    db.commit()


FORGOT_SENT = {"message": "Si un compte actif correspond à cette adresse, un e-mail avec un lien vient d'être envoyé. Pensez à regarder dans les indésirables."}


@router.post("/auth/forgot", status_code=202)
def forgot_password(body: ForgotIn, request: Request, background: BackgroundTasks, db: Session = Depends(get_db)) -> dict:
    _limit(db, request, "forgot")
    if settings.env == "production" and not mail.configured():  # réglage global : ne révèle rien sur les comptes
        db.commit()
        return {"message": "L'envoi d'e-mails n'est pas encore configuré : demandez un nouveau lien à votre administrateur."}
    token = accounts.request_password_reset(db, email=body.email)
    db.commit()
    if token:  # envoi après la réponse : même durée que l'adresse existe ou non
        link = f"{settings.public_url.rstrip('/')}/activation#reset=1&token={token}"
        background.add_task(mail.send, security.normalize_email(body.email), "Yaka Farm : nouveau mot de passe", (
            "Bonjour,\n\nVous avez demandé à changer votre mot de passe Yaka Farm. Ouvrez ce lien pour en choisir un nouveau "
            f"(valable {settings.reset_minutes} minutes, une seule fois) :\n\n{link}\n\n"
            "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe actuel reste valable.\n"
        ))
    return FORGOT_SENT


SIGNUP_SENT = {"message": "Demande envoyée. Vous pourrez vous connecter dès que l'administrateur l'aura acceptée."}


@router.post("/auth/register", status_code=202)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)) -> dict:
    _limit(db, request, "register")
    try:
        admin = accounts.register(db, email=body.email, display_name=body.display_name, password=body.password, admin_code=body.admin_code)
    except accounts.AccountError as err:
        _fail(db, err, 503 if err.code in ("not_ready", "signups_full") else 400)
    db.commit()
    if admin:
        return {"message": "Compte administrateur principal créé. Vous pouvez vous connecter.", "admin": True}
    return SIGNUP_SENT  # identique que l'adresse ait déjà un compte ou non


@router.post("/auth/password", status_code=204)
def change_password(body: PasswordChangeIn, request: Request, ctx: Context = Depends(current_context), db: Session = Depends(get_db)) -> None:
    _limit(db, request, "password")  # une session volée ne doit pas servir à essayer des mots de passe
    try:
        accounts.change_password(db, ctx.session, current=body.current_password, new=body.new_password)
    except accounts.AccountError as err:
        _fail(db, err)
    db.commit()


@router.get("/auth/me")
def me(ctx: Context = Depends(current_context), db: Session = Depends(get_db)) -> MeOut:
    return _me(db, ctx.membership, ctx.session.personal_device)


def _member_out(m: Membership) -> MemberOut:
    return MemberOut(
        user_id=m.user_id, email=m.user.email, display_name=m.participant.display_name, profile=m.profile,
        active=m.user.active, has_password=m.user.password_hash is not None, pending=m.user.signup_requested_at is not None,
    )


@router.get("/members")
def list_members(ctx: Context = Depends(require(Module.ACCESS, Action.READ)), db: Session = Depends(get_db)) -> list[MemberOut]:
    accounts.purge_stale_signups(db)  # aussi ici : le délai de 30 jours tient même sans nouvelle inscription
    db.commit()
    rows = db.scalars(
        select(Membership)
        .where(Membership.project_id == ctx.membership.project_id)
        .options(selectinload(Membership.user), selectinload(Membership.participant))
    ).all()
    return sorted(
        (_member_out(m) for m in rows),
        key=lambda m: m.display_name.lower(),
    )


@router.post("/members", status_code=201)
def create_member(body: MemberIn, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> MemberCreatedOut:
    project = db.get(Project, ctx.membership.project_id)
    try:
        created = accounts.create_member(db, project=project, email=body.email, display_name=body.display_name, profile=body.profile, actor=ctx.membership)
    except accounts.AccountError as err:
        db.rollback()
        raise HTTPException(409 if err.code == "email_taken" else 400, {"code": err.code, "message": err.message})
    db.commit()
    m = created.membership
    return MemberCreatedOut(
        user_id=m.user_id, email=m.user.email, display_name=m.participant.display_name, profile=m.profile, active=False,
        activation_token=created.activation_token,
    )


def _manage(db: Session, fn, *args):
    try:
        result = fn(db, *args)
    except accounts.AccountError as err:
        db.rollback()
        status = 404 if err.code == "not_found" else 403 if err.code in ("protected", "forbidden_profile", "self") else 400 if err.code in ("duplicate_grant", "invalid_scope") else 409
        raise HTTPException(status,
                            {"code": err.code, "message": err.message})
    db.commit()
    return result


@router.post("/members/{user_id}/deactivate")
def deactivate_member(user_id: uuid.UUID, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> MemberOut:
    return _member_out(_manage(db, accounts.deactivate, ctx.membership, user_id))


@router.post("/members/{user_id}/reactivate")
def reactivate_member(user_id: uuid.UUID, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> MemberOut:
    return _member_out(_manage(db, accounts.reactivate, ctx.membership, user_id))


@router.post("/members/{user_id}/activation-link")
def member_activation_link(user_id: uuid.UUID, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> MemberCreatedOut:
    target, token = _manage(db, accounts.new_activation_link, ctx.membership, user_id)
    return MemberCreatedOut(**_member_out(target).model_dump(), activation_token=token)


@router.post("/members/{user_id}/approve")
def approve_member(user_id: uuid.UUID, body: ApproveIn, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> MemberOut:
    return _member_out(_manage(db, accounts.approve_signup, ctx.membership, user_id, body.profile))


@router.post("/members/{user_id}/reject", status_code=204)
def reject_member(user_id: uuid.UUID, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> None:
    _manage(db, accounts.reject_signup, ctx.membership, user_id)


class AnonymizeIn(BaseModel):
    confirm: str  # doit valoir « ANONYMISER » : action irréversible


@router.post("/members/{user_id}/anonymize")
def anonymize_member(user_id: uuid.UUID, body: AnonymizeIn, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> MemberOut:
    if body.confirm != "ANONYMISER":
        raise HTTPException(400, {"code": "confirmation_required", "message": "Confirmez en tapant ANONYMISER."})
    return _member_out(_manage(db, accounts.anonymize, ctx.membership, user_id))


def _permissions_out(db: Session, ctx: Context, user_id: uuid.UUID) -> PermissionsOut:
    target = db.scalar(
        select(Membership).where(Membership.user_id == user_id, Membership.project_id == ctx.membership.project_id)
        .options(selectinload(Membership.user), selectinload(Membership.participant), selectinload(Membership.grants))
    )
    if target is None:
        raise HTTPException(404, {"code": "not_found", "message": "Membre introuvable."})
    editable = (
        ctx.membership.profile == Profile.PRINCIPAL_ADMIN and target.user_id != ctx.membership.user_id
        and target.profile != Profile.PRINCIPAL_ADMIN
    )
    return PermissionsOut(
        user_id=target.user_id, display_name=target.participant.display_name, profile=target.profile, editable=editable,
        acl_version=target.acl_version,
        grants=[GrantIO(module=g.module, action=g.action, scope=g.scope, effect=g.effect) for g in target.grants],
        defaults=[GrantIO(**vars(g)) for g in accounts.profile_defaults(target.profile)],
        effective=effective_permissions(target),
    )


@router.get("/members/{user_id}/permissions")
def get_permissions(user_id: uuid.UUID, ctx: Context = Depends(require(Module.ACCESS, Action.READ)), db: Session = Depends(get_db)) -> PermissionsOut:
    return _permissions_out(db, ctx, user_id)


@router.put("/members/{user_id}/permissions")
def put_permissions(user_id: uuid.UUID, body: PermissionsIn, ctx: Context = Depends(require(Module.ACCESS, Action.WRITE)), db: Session = Depends(get_db)) -> PermissionsOut:
    grants = [accounts.GrantInput(**g.model_dump()) for g in body.grants]
    _manage(db, accounts.set_grants, ctx.membership, user_id, body.acl_version, grants)
    return _permissions_out(db, ctx, user_id)
