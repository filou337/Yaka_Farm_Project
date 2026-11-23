import hmac
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core import security
from app.db import get_db
from app.models import Action, Membership, Module, Scope, UserSession
from app.services import accounts
from app.services.permissions import can

SESSION_COOKIE = "yf_session"
CSRF_COOKIE = "yf_csrf"
CSRF_HEADER = "X-CSRF-Token"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


@dataclass
class Context:
    session: UserSession
    membership: Membership


def current_context(request: Request, db: Session = Depends(get_db)) -> Context:
    token = request.cookies.get(SESSION_COOKIE)
    session = accounts.session_from_token(db, token) if token else None
    if session is None:
        raise HTTPException(401, {"code": "not_authenticated", "message": "Connexion requise."})
    # Protection CSRF : toute requête qui modifie des données doit renvoyer le jeton CSRF dans un en-tête.
    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not hmac.compare_digest(security.token_hash(sent), session.csrf_hash):
            raise HTTPException(403, {"code": "csrf", "message": "Jeton de sécurité manquant ou invalide."})
    membership = accounts.membership_for(db, session.user_id)
    if membership is None or not membership.user.active:
        raise HTTPException(403, {"code": "inactive", "message": "Compte inactif."})
    return Context(session=session, membership=membership)


def require(module: Module, action: Action, scope: Scope = Scope.PROJECT):
    def checker(ctx: Context = Depends(current_context)) -> Context:
        if not can(ctx.membership, module, action, scope):
            raise HTTPException(403, {"code": "forbidden", "message": "Vous n'avez pas ce droit."})
        return ctx

    return checker
