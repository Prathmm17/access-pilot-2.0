from enum import Enum
from fastapi import Depends, Header, HTTPException, status
from app.core.config import Settings, get_settings


class FailureMode(str, Enum):
    TIMEOUT = "timeout"
    RATE_LIMIT = "rate_limit"
    DUPLICATE_REQUEST = "duplicate_request"
    STALE_RECORD = "stale_record"
    SERVICE_FAILURE = "service_failure"
    PARTIAL_WORKFLOW_FAILURE = "partial_workflow_failure"
    SILENT_NOOP = "silent_noop"


def resolve_test_failure_mode(
    x_test_failure_mode: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> FailureMode | None:
    """Controlled test-only failure injection.

    Strictly ignored/rejected unless APP_ENV is development/test AND
    ENABLE_FAILURE_INJECTION=true.
    """
    if not x_test_failure_mode:
        return None
    if not settings.failure_injection_allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Test failure injection is disabled outside authorized development/test environments.",
        )
    try:
        return FailureMode(x_test_failure_mode.strip().lower())
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported X-Test-Failure-Mode '{x_test_failure_mode}'.",
        ) from exc


def maybe_raise_injected_failure(
    mode: FailureMode | None,
    *,
    stage: str = "pre_execution",
) -> None:
    """Raise deterministic HTTP failures for controlled test verification."""
    if mode is None:
        return

    if stage == "pre_execution":
        if mode == FailureMode.TIMEOUT:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="Injected test failure: simulated adapter timeout.",
            )
        if mode == FailureMode.RATE_LIMIT:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Injected test failure: simulated rate limit exceeded.",
                headers={"Retry-After": "30"},
            )
        if mode == FailureMode.DUPLICATE_REQUEST:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Injected test failure: duplicate operation conflict.",
            )
        if mode == FailureMode.STALE_RECORD:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Injected test failure: stale record version conflict.",
            )
        if mode == FailureMode.SERVICE_FAILURE:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Injected test failure: simulated downstream enterprise service failure.",
            )

    if stage == "mid_workflow" and mode == FailureMode.PARTIAL_WORKFLOW_FAILURE:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Injected test failure: partial workflow failure after step 1 receipt persisted.",
        )
