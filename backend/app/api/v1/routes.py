from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.companies import router as companies_router
from app.api.v1.experiments import router as experiments_router
from app.api.v1.research_runs import router as research_runs_router
from app.api.v1.watchlist import router as watchlist_router

router = APIRouter()
router.include_router(auth_router)
router.include_router(research_runs_router, prefix="/research-runs")
router.include_router(experiments_router, prefix="/experiments")
router.include_router(companies_router, prefix="/companies")
router.include_router(watchlist_router, prefix="/watchlist")
