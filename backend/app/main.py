import asyncio
from contextlib import asynccontextmanager
import logging
import time
import uuid
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from app.api.routes import (
    approvals,
    auth,
    audit,
    employees,
    firewall,
    leave,
    modules,
    permissions,
    policies,
    services,
    tickets,
)
from app.core.config import get_settings
from app.core.logging import configure_logging, correlation_id_ctx
from app.core.problem_radar import run_problem_radar_scan
from app.db.bootstrap import ensure_postgres_bootstrapped
from app.db.session import get_engine, get_session_factory

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger("accesspilot.backend")


@asynccontextmanager
async def _lifespan(_app: FastAPI):  # type: ignore[no-untyped-def]
    ensure_postgres_bootstrapped(get_settings())
    stop_event = asyncio.Event()
    radar_task: asyncio.Task[None] | None = None

    async def _radar_loop() -> None:
        factory = get_session_factory()
        interval = max(10, settings.problem_radar_interval_seconds)
        while not stop_event.is_set():
            try:
                with factory() as db:
                    run_problem_radar_scan(db, triggered_by=None)
            except Exception as exc:
                logger.warning("problem_radar_scheduler_error", extra={"error": str(exc)})
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=interval)
            except asyncio.TimeoutError:
                continue

    if settings.enable_problem_radar_scheduler and settings.app_env.lower() != "test":
        radar_task = asyncio.create_task(_radar_loop())
    try:
        yield
    finally:
        stop_event.set()
        if radar_task is not None:
            radar_task.cancel()
            try:
                await radar_task
            except asyncio.CancelledError:
                pass


def create_app() -> FastAPI:
    app = FastAPI(
        title="AccessPilot AI 2.0 - Nexora Enterprise Backend",
        version="0.3.0",
        description="Authoritative policy, RBAC, HITL approvals, intelligence modules, and Nexora Technologies synthetic system of record.",
        lifespan=_lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def structured_request_logging(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        corr_id = request.headers.get("X-Correlation-ID") or uuid.uuid4().hex[:12]
        token = correlation_id_ctx.set(corr_id)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            logger.info(
                "http_request",
                extra={
                    "method": request.method,
                    "path": request.url.path,
                    "duration_ms": duration_ms,
                },
            )
            correlation_id_ctx.reset(token)
        response.headers["X-Correlation-ID"] = corr_id
        return response

    @app.get("/healthz", tags=["health"])
    def healthz() -> dict[str, object]:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        return {
            "status": "ok",
            "service": "nexora-enterprise-backend",
            "company": "Nexora Technologies",
            "app_env": settings.app_env,
        }

    app.include_router(auth.router)
    app.include_router(employees.router)
    app.include_router(policies.router)
    app.include_router(permissions.router)
    app.include_router(leave.router)
    app.include_router(tickets.router)
    app.include_router(approvals.router)
    app.include_router(services.router)
    app.include_router(audit.router)
    app.include_router(firewall.router)
    app.include_router(modules.router)

    return app


app = create_app()
