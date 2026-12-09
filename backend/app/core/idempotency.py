import hashlib
import json
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models.governance import IdempotencyRecord


def compute_request_hash(payload: Any) -> str:
    serialized = json.dumps(payload, sort_keys=True, default=str)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def check_idempotency(
    db: Session,
    *,
    idempotency_key: str | None,
    actor_id: str,
    endpoint: str,
    payload: Any,
) -> tuple[str | None, dict[str, Any] | None]:
    """Return (request_hash, cached_response) or raise 409 if payload differs."""
    if not idempotency_key:
        return None, None

    req_hash = compute_request_hash(payload)
    existing = db.scalar(
        select(IdempotencyRecord).where(
            IdempotencyRecord.idempotency_key == idempotency_key,
            IdempotencyRecord.actor_id == actor_id,
            IdempotencyRecord.endpoint == endpoint,
        )
    )
    if existing is None:
        return req_hash, None

    if existing.request_hash != req_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Idempotency-Key reused with different request parameters.",
        )

    return req_hash, {
        "status_code": existing.status_code,
        "body": json.loads(existing.response_json),
    }


def save_idempotency(
    db: Session,
    *,
    idempotency_key: str | None,
    actor_id: str,
    endpoint: str,
    request_hash: str | None,
    status_code: int,
    response_body: dict[str, Any],
) -> None:
    if not idempotency_key or not request_hash:
        return
    record = IdempotencyRecord(
        idempotency_key=idempotency_key,
        actor_id=actor_id,
        endpoint=endpoint,
        request_hash=request_hash,
        status_code=status_code,
        response_json=json.dumps(response_body, default=str),
    )
    db.add(record)
