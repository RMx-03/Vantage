import asyncio
from contextlib import asynccontextmanager
import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.errors import vantage_error_response
from app.api.v1.routes import router as v1_router
from app.core.config import (
    settings,
    validate_auth_settings,
    validate_email_settings,
)
from app.db.session import engine
from app.domain.errors import RUN_ALREADY_FINALIZED, SafeError, VantageError
from app.services.experiments import get_experiment_executor
from app.services.run_executor import get_run_executor
from app.telemetry.tracing import configure_telemetry, get_tracer

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Lifespan (startup / shutdown)
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Fail closed before serving a single request. PyJWT signs and verifies
    # HS256 with a zero-length key and only warns, so an application that boots
    # without a real secret issues tokens anyone can forge.
    validate_auth_settings(settings)
    validate_email_settings(settings)
    configure_telemetry(app)
    # Each lifespan owns a fresh executor, so a drained one never leaks into
    # the next startup in the same process.
    get_run_executor.cache_clear()
    executor = get_run_executor()
    get_experiment_executor.cache_clear()
    experiment_executor = get_experiment_executor()
    logger.info("Vantage backend started")
    logger.info("Swagger UI available at http://localhost:8000/docs")
    logger.info("Ollama endpoint configured at %s", settings.OLLAMA_BASE_URL)
    yield
    logger.info("Vantage backend shutting down")
    executor.begin_drain()
    experiment_executor.begin_drain()
    # uvicorn stops accepting connections before lifespan shutdown, so
    # SERVICE_DRAINING only guards unusual setups.
    if not await asyncio.to_thread(
        executor.wait_idle, settings.RUN_SHUTDOWN_GRACE_SECONDS
    ):
        # Read-time expiry finalizes these runs later.
        logger.warning(
            "shutdown left research runs in flight count=%s",
            executor.in_flight_count,
        )
    executor.shutdown()
    # Experiments get no grace period: the read-time sweep marks them interrupted.
    experiment_executor.shutdown()


# ---------------------------------------------------------------------------
# Application
# ---------------------------------------------------------------------------

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "**Vantage** provides transparent, traceable end-of-day research "
        "assistance for supported US-listed equities."
    ),
    lifespan=lifespan,
)

# ---------------------------------------------------------------------------
# Exception Handlers
# ---------------------------------------------------------------------------


@app.exception_handler(VantageError)
async def vantage_error_handler(request: Request, exc: VantageError) -> JSONResponse:
    return vantage_error_response(exc)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    safe_error = SafeError(
        code="VALIDATION_ERROR",
        message="Request validation failed.",
        retryable=False,
    )
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": safe_error.model_dump()},
    )


# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def forbid_caching_auth_responses(request: Request, call_next):
    # Auth responses carry access tokens and the caller's identity, and reach the
    # browser through Vercel's edge. Set here rather than per route: refresh
    # failures and exception handlers build fresh responses that a per-route
    # header would miss.
    response = await call_next(request)
    auth_path = f"{settings.API_V1_PREFIX.rstrip('/')}/auth"
    path = request.url.path
    if path == auth_path or path.startswith(auth_path + "/"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
    return response


@app.middleware("http")
async def research_run_trace(request: Request, call_next):
    research_runs_path = f"{settings.API_V1_PREFIX.rstrip('/')}/research-runs"
    if request.method == "POST" and request.url.path.rstrip("/") == research_runs_path:
        with get_tracer().start_as_current_span("research_run"):
            return await call_next(request)
    return await call_next(request)


# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------

app.include_router(v1_router, prefix=settings.API_V1_PREFIX)

_schemas: dict[bool, dict[str, Any]] = {}


def _openapi() -> dict[str, Any]:
    """The schema, without the workbench while its flag is off (its routes 404)."""
    enabled = settings.RESEARCH_WORKBENCH_ENABLED
    if enabled not in _schemas:
        hidden = f"{settings.API_V1_PREFIX}/experiments"
        _schemas[enabled] = get_openapi(
            title=app.title,
            version=app.version,
            openapi_version=app.openapi_version,
            description=app.description,
            routes=[
                r
                for r in app.routes
                if enabled or not getattr(r, "path", "").startswith(hidden)
            ],
            separate_input_output_schemas=app.separate_input_output_schemas,
        )
    return _schemas[enabled]


app.openapi = _openapi  # type: ignore[method-assign]

# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------


@app.get("/", tags=["health"], summary="Health check")
async def health_check() -> dict:
    """
    Root health-check endpoint.

    Returns the application status and current version. Use this to confirm
    the server is running before sending analysis requests.
    """
    return {"status": "ok", "version": settings.APP_VERSION}


@app.get(
    "/ready",
    tags=["health"],
    summary="Readiness check",
    responses={503: {"description": "The database does not answer."}},
)
def readiness_check() -> JSONResponse:
    """Whether the service can do its work: the database answers a query."""
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        # The type only: a driver message can name the host and user.
        logger.error("readiness check failed error=%s", type(exc).__name__)
        return JSONResponse({"status": "unavailable"}, status_code=503)
    return JSONResponse({"status": "ok"})
