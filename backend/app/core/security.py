import hmac
from datetime import datetime, timedelta, timezone
from typing import Any
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from jwt import InvalidTokenError
from sqlalchemy.orm import Session
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.employees import Employee

_hasher = PasswordHasher()
_bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(plain_password: str) -> str:
    return _hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False


def create_access_token(
    *,
    subject_id: str,
    role: str,
    employee_code: str,
    settings: Settings,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": subject_id,
        "role": role,
        "employee_code": employee_code,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_expire_minutes)).timestamp()),
    }
    return jwt.encode(
        payload,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    try:
        return jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
    except InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc


def get_current_employee(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    x_internal_service_token: str | None = Header(default=None),
    x_acting_user_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Employee:
    """Resolve authenticated Nexora employee from JWT Bearer token or verified service token.

    Never trusts unauthenticated role or user headers.
    """
    employee_id: str | None = None

    if credentials is not None and credentials.scheme.lower() == "bearer":
        payload = decode_access_token(credentials.credentials, settings)
        sub = payload.get("sub")
        if not isinstance(sub, str) or not sub:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token missing valid subject.",
            )
        employee_id = sub
    elif (
        x_internal_service_token is not None
        and x_acting_user_id is not None
        and len(settings.internal_service_token) >= 16
        and len(x_internal_service_token) >= 16
        and hmac.compare_digest(
            x_internal_service_token, settings.internal_service_token
        )
    ):
        employee_id = x_acting_user_id
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    employee = db.get(Employee, employee_id)
    if employee is None or employee.status == "offboarding":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated user account not found or inactive.",
        )
    return employee


def get_human_jwt_employee(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Employee:
    """Require an authenticated human Bearer JWT (never accepts service tokens)."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Human Bearer JWT authentication required.",
        )
    payload = decode_access_token(credentials.credentials, settings)
    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing valid subject.",
        )
    employee = db.get(Employee, sub)
    if employee is None or employee.status == "offboarding":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated human account not found or inactive.",
        )
    return employee


def get_service_acting_employee(
    x_internal_service_token: str | None = Header(default=None),
    x_acting_user_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Employee:
    """Require verified internal service token bound to a server-supplied acting employee ID."""
    if (
        x_internal_service_token is None
        or x_acting_user_id is None
        or len(settings.internal_service_token) < 16
        or len(x_internal_service_token) < 16
        or not hmac.compare_digest(
            x_internal_service_token, settings.internal_service_token
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Trusted internal service token and acting user identity required.",
        )
    employee = db.get(Employee, x_acting_user_id)
    if employee is None or employee.status == "offboarding":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Acting employee account not found or inactive.",
        )
    return employee


def verify_internal_service_token(
    x_internal_service_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Require verified internal service token for gateway-only bridge operations."""
    if (
        x_internal_service_token is None
        or len(settings.internal_service_token) < 16
        or len(x_internal_service_token) < 16
        or not hmac.compare_digest(
            x_internal_service_token, settings.internal_service_token
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Trusted internal service token required.",
        )
