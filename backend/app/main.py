from fastapi import FastAPI

from app.api.dashboard_routes import router as dashboard_router
from app.api.finance_routes import router as finance_router
from app.api.import_routes import router as import_router
from app.api.routes import router
from app.api.stock_routes import router as stock_router

app = FastAPI(title="Yaka Farm API", version="0.1.0")
app.include_router(router)
app.include_router(finance_router)
app.include_router(stock_router)
app.include_router(dashboard_router)
app.include_router(import_router)
