"""Décisions d'accès : refus par défaut, refus explicite prioritaire, contrôle à chaque requête."""

from app.models import Action, Effect, Membership, Module, PermissionGrant, Profile, Scope

# Droits accordés à la création d'un membre, selon son profil.
# Les stocks ne sont pas accordés au comptable ni aux membres : décision encore ouverte (refus par défaut).
DEFAULT_GRANTS: dict[Profile, list[tuple[Module, Action, Scope]]] = {
    Profile.PRINCIPAL_ADMIN: [],  # tous les droits, voir can()
    Profile.ADMIN: [],  # droits choisis un par un par Jordan
    Profile.ACCOUNTANT: [
        (Module.FINANCE, Action.READ, Scope.SELF),
        (Module.FINANCE, Action.READ, Scope.PROJECT),
        (Module.FINANCE, Action.WRITE, Scope.PROJECT),
        (Module.OPERATIONS, Action.READ, Scope.PROJECT),
        (Module.OPERATIONS, Action.WRITE, Scope.PROJECT),
        (Module.REPORTS, Action.READ, Scope.PROJECT),
        (Module.REPORTS, Action.EXPORT, Scope.PROJECT),
    ],
    Profile.MEMBER: [
        (Module.FINANCE, Action.READ, Scope.SELF),
    ],
}


def default_grants(profile: Profile) -> list[PermissionGrant]:
    return [PermissionGrant(module=m, action=a, scope=s, effect=Effect.ALLOW) for m, a, s in DEFAULT_GRANTS[profile]]


def can(membership: Membership, module: Module, action: Action, scope: Scope = Scope.PROJECT) -> bool:
    """Un droit PROJECT couvre aussi SELF ; un DENY sur le même module/action l'emporte toujours."""
    if not membership.user.active:
        return False
    if membership.profile == Profile.PRINCIPAL_ADMIN:
        return True
    # Seul l'administrateur principal peut gérer les autorisations administratives en V1.
    if module == Module.ACCESS and action != Action.READ and membership.profile != Profile.ADMIN:
        return False
    covering = {Scope.PROJECT} if scope == Scope.PROJECT else {Scope.SELF, Scope.PROJECT}
    relevant = [g for g in membership.grants if g.module == module and g.action == action and g.scope in covering]
    if any(g.effect == Effect.DENY for g in relevant):
        return False
    return any(g.effect == Effect.ALLOW for g in relevant)


def effective_permissions(membership: Membership) -> list[str]:
    """Liste lisible par l'interface, ex. 'FINANCE:READ:SELF'. L'interface s'en sert pour l'affichage seulement."""
    out = []
    for module in Module:
        for action in Action:
            for scope in Scope:
                if can(membership, module, action, scope):
                    out.append(f"{module.value}:{action.value}:{scope.value}")
    return out
