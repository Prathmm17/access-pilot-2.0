"""Idempotent Postgres migration and synthetic seed bootstrap for serverless deployments."""

import logging
from pathlib import Path
from alembic import command
from alembic.config import Config
from sqlalchemy import func, inspect, select, text
from app.core.config import Settings, get_settings
from app.db.seed import seed_nexora_data
from app.db.session import get_engine, get_session_factory
from app.models.employees import Employee

logger = logging.getLogger("accesspilot.bootstrap")
_bootstrapped = False


def ensure_postgres_bootstrapped(settings: Settings | None = None) -> None:
    """Run Alembic migrations and synthetic seeding once for PostgreSQL deployments."""
    global _bootstrapped
    if _bootstrapped:
        return

    cfg = settings or get_settings()
    url = cfg.resolved_database_url
    if url.startswith("sqlite"):
        _bootstrapped = True
        return

    engine = get_engine()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_dir = backend_dir / "alembic"

    with engine.connect() as conn:
        conn.execute(text("SELECT pg_advisory_lock(72001)"))
        conn.commit()
        try:
            has_employees = inspect(conn).has_table("employees")
            if not has_employees:
                alembic_cfg = Config()
                alembic_cfg.set_main_option("script_location", str(alembic_dir))
                alembic_cfg.set_main_option("sqlalchemy.url", url)
                command.upgrade(alembic_cfg, "head")
                logger.info("postgres_migrations_complete")
        finally:
            conn.execute(text("SELECT pg_advisory_unlock(72001)"))
            conn.commit()

    if cfg.is_local_dev_or_test:
        factory = get_session_factory()
        with factory() as db:
            count = db.scalar(select(func.count()).select_from(Employee)) or 0
            if count == 0:
                summary = seed_nexora_data(db, settings=cfg)
                logger.info("postgres_synthetic_seed_complete", extra={"summary": summary})

    _bootstrapped = True
