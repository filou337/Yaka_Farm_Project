"""Données de démonstration pour les tests de bout en bout (base de TEST uniquement : elle est vidée).

YAKA_DATABASE_URL=postgresql+psycopg://yaka:yaka_dev@localhost:5434/yaka_test .venv/bin/python scripts/seed_e2e.py
"""

import os
import sys
from datetime import date
from decimal import Decimal as D

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.config import settings  # noqa: E402

if not settings.database_url.endswith("_test"):
    sys.exit("Refusé : ce script vide la base. Utilisez une base dont le nom finit par _test.")

from app.db import Base, SessionLocal, engine  # noqa: E402
from app.models import Activity, Currency, Direction, Location, MovementKind, Product, Project, TreasuryAccount  # noqa: E402
from app.services import accounts, stocks  # noqa: E402

Base.metadata.drop_all(engine)
Base.metadata.create_all(engine)
with SessionLocal() as db:
    adm = accounts.bootstrap(db, project_name="Yaka Farm", email="jordan@exemple.fr", display_name="Jordan", password="motdepasse-solide")
    project = db.get(Project, adm.project_id)
    project.cfa_currency = Currency.XOF
    caisse = TreasuryAccount(project_id=project.id, name="Caisse terrain", currency=Currency.XOF, opening_balance=D(0), opening_date=date(2026, 1, 1))
    tomates = Product(project_id=project.id, name="Tomates", unit="kg")
    magasin = Location(project_id=project.id, name="Magasin")
    db.add_all([caisse, tomates, magasin, Activity(project_id=project.id, name="Maraîchage")])
    db.flush()
    stocks.apply_moves(db, project.id, adm.user_id, [
        stocks.MoveRequest(tomates.id, magasin.id, Direction.IN, MovementKind.HARVEST, D(100), date(2026, 11, 1)),
    ])
    db.commit()
print("Données e2e prêtes : jordan@exemple.fr / motdepasse-solide")
