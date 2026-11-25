from fastapi import FastAPI

from app.api.accounting_routes import router as accounting_router
from app.api.campaign_routes import router as campaign_router
from app.api.dashboard_routes import router as dashboard_router
from app.api.export_routes import router as export_router
from app.api.finance_routes import router as finance_router
from app.api.import_routes import router as import_router
from app.api.routes import router
from app.api.stock_routes import router as stock_router
from app.core.config import settings
from app.web import mount_frontend

# En production, la documentation interactive n'est pas publiée (elle révélerait toutes les routes).
_docs = settings.env != "production"
app = FastAPI(
    title="Yaka Farm API",
    version="1.0.0",
    docs_url="/api/docs" if _docs else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if _docs else None,
)
app.include_router(router)
app.include_router(finance_router)
app.include_router(stock_router)
app.include_router(dashboard_router)
app.include_router(import_router)
app.include_router(accounting_router)
app.include_router(export_router)
app.include_router(campaign_router)

# Hébergement en un seul service : l'API sert aussi l'interface (à déclarer en dernier).
if settings.static_dir:
    mount_frontend(app, settings.static_dir)
