import uuid

from pydantic import BaseModel, Field

from app.models import Profile


class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)
    personal_device: bool = False


class ActivateIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=200)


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


class MemberCreatedOut(MemberOut):
    activation_token: str
