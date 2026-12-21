import uuid

from pydantic import BaseModel, Field

from app.models import Action, Effect, Module, Profile, Scope


class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)
    personal_device: bool = False


class ActivateIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=200)


class ForgotIn(BaseModel):
    email: str = Field(max_length=254)


class RegisterIn(BaseModel):
    email: str = Field(max_length=254)
    display_name: str = Field(max_length=120)
    password: str = Field(max_length=200)
    admin_code: str = Field(default="", max_length=200)


class PasswordChangeIn(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(max_length=200)


class ApproveIn(BaseModel):
    profile: Profile = Profile.MEMBER


class MeOut(BaseModel):
    user_id: uuid.UUID
    email: str
    display_name: str
    profile: Profile
    project_id: uuid.UUID
    project_name: str
    permissions: list[str]
    # Mode hors ligne autorisé seulement sur un appareil personnel (Architecture §9).
    personal_device: bool = False
    offline_days: int = 7


class MemberIn(BaseModel):
    email: str = Field(max_length=254)
    display_name: str = Field(min_length=1, max_length=120)
    profile: Profile


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str
    display_name: str
    profile: Profile
    active: bool
    has_password: bool = False  # réactivable directement (sinon : nouveau lien d'activation)
    pending: bool = False  # demande d'inscription en attente de validation


class MemberCreatedOut(MemberOut):
    activation_token: str


class GrantIO(BaseModel):
    module: Module
    action: Action
    scope: Scope
    effect: Effect = Effect.ALLOW


class PermissionsOut(BaseModel):
    user_id: uuid.UUID
    display_name: str
    profile: Profile
    editable: bool  # modifiable par l'utilisateur connecté
    acl_version: int
    grants: list[GrantIO]
    defaults: list[GrantIO]  # droits par défaut du profil, pour « réinitialiser »
    effective: list[str]  # droits réellement accordés, ex. FINANCE:READ:SELF


class PermissionsIn(BaseModel):
    acl_version: int
    grants: list[GrantIO] = Field(max_length=60)
