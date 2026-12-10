from functools import lru_cache
from pathlib import Path
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Typed backend configuration loaded from environment and .env."""

    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field(default="development", alias="APP_ENV")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    backend_host: str = Field(default="127.0.0.1", alias="BACKEND_HOST")
    backend_port: int = Field(default=8000, alias="BACKEND_PORT")
    database_url: str = Field(
        default="sqlite:///./backend/accesspilot_dev.db",
        validation_alias=AliasChoices("DATABASE_URL", "POSTGRES_URL"),
    )
    jwt_secret_key: str = Field(
        default="dev-only-synthetic-jwt-secret-key-min-32-chars",
        alias="JWT_SECRET_KEY",
    )
    jwt_algorithm: str = Field(default="HS256", alias="JWT_ALGORITHM")
    jwt_expire_minutes: int = Field(default=60, alias="JWT_EXPIRE_MINUTES")
    internal_service_token: str = Field(
        default="dev-only-internal-service-token",
        alias="INTERNAL_SERVICE_TOKEN",
    )
    enable_failure_injection: bool = Field(
        default=False,
        alias="ENABLE_FAILURE_INJECTION",
    )
    enable_problem_radar_scheduler: bool = Field(
        default=True,
        alias="ENABLE_PROBLEM_RADAR_SCHEDULER",
    )
    problem_radar_interval_seconds: int = Field(
        default=120,
        alias="PROBLEM_RADAR_INTERVAL_SECONDS",
    )
    cors_origins: str = Field(
        default="http://127.0.0.1:5173,http://localhost:5173",
        alias="CORS_ORIGINS",
    )

    @property
    def is_local_dev_or_test(self) -> bool:
        return self.app_env.lower() in {"development", "test"}

    @property
    def failure_injection_allowed(self) -> bool:
        return self.is_local_dev_or_test and self.enable_failure_injection

    @property
    def resolved_database_url(self) -> str:
        prefix = "sqlite:///./"
        if self.database_url.startswith(prefix):
            rel = self.database_url[len(prefix) :]
            abs_path = (REPO_ROOT / rel).resolve()
            return f"sqlite:///{abs_path.as_posix()}"
        if self.database_url.startswith("postgres://"):
            return "postgresql+psycopg://" + self.database_url[len("postgres://") :]
        if self.database_url.startswith("postgresql://"):
            return "postgresql+psycopg://" + self.database_url[len("postgresql://") :]
        return self.database_url

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    if not settings.is_local_dev_or_test and (
        "dev-only" in settings.jwt_secret_key or len(settings.jwt_secret_key) < 32
    ):
        raise RuntimeError(
            "Production APP_ENV requires a strong non-default JWT_SECRET_KEY (>= 32 chars)."
        )
    return settings
