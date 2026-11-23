import os

# Base de test séparée, configurée avant d'importer l'application.
os.environ["YAKA_DATABASE_URL"] = os.environ.get(
    "YAKA_TEST_DATABASE_URL", "postgresql+psycopg://yaka:yaka_dev@localhost:5434/yaka_test"
)
os.environ["YAKA_COOKIE_SECURE"] = "false"

import pytest
from fastapi.testclient import TestClient

from app.db import Base, SessionLocal, engine
from app.main import app
from app.models import Profile
from app.services import accounts

ADMIN_EMAIL = "jordan@exemple.fr"
ADMIN_PASSWORD = "motdepasse-solide"


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        accounts.bootstrap(db, project_name="Yaka Farm", email=ADMIN_EMAIL, display_name="Jordan", password=ADMIN_PASSWORD)
        db.commit()
    yield


def make_client() -> TestClient:
    return TestClient(app, base_url="http://localhost")


def login(client: TestClient, email: str, password: str):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    if r.status_code == 200:
        client.headers["X-CSRF-Token"] = client.cookies["yf_csrf"]
    return r


@pytest.fixture
def admin() -> TestClient:
    c = make_client()
    assert login(c, ADMIN_EMAIL, ADMIN_PASSWORD).status_code == 200
    return c


def create_active_member(admin: TestClient, email: str, profile: Profile, password: str = "un-mot-de-passe") -> TestClient:
    r = admin.post("/api/members", json={"email": email, "display_name": email.split("@")[0], "profile": profile.value})
    assert r.status_code == 201, r.text
    c = make_client()
    assert c.post("/api/auth/activate", json={"token": r.json()["activation_token"], "password": password}).status_code == 204
    assert login(c, email, password).status_code == 200
    return c
