import json
import uuid
from typing import Any
from sqlalchemy.orm import Session
from app.core.logging import correlation_id_ctx
from app.models.governance import AuditEvent
from app.models.workflows import ActionReceipt


def new_operation_id(prefix: str = "op") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:16]}"


def record_audit_event(
    db: Session,
    *,
    actor_id: str | None,
    actor_role: str,
    action: str,
    resource_type: str,
    resource_id: str,
    outcome: str,
    operation_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> AuditEvent:
    ev = AuditEvent(
        correlation_id=correlation_id_ctx.get(),
        operation_id=operation_id,
        actor_id=actor_id,
        actor_role=actor_role,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome=outcome,
        details_json=json.dumps(details or {}, default=str),
    )
    db.add(ev)
    return ev


def record_action_receipt(
    db: Session,
    *,
    operation_id: str,
    adapter_name: str,
    action_name: str,
    target_resource: str,
    status: str,
    session_record_id: str | None = None,
    payload: dict[str, Any] | None = None,
    result: dict[str, Any] | None = None,
) -> ActionReceipt:
    receipt = ActionReceipt(
        operation_id=operation_id,
        session_record_id=session_record_id,
        adapter_name=adapter_name,
        action_name=action_name,
        target_resource=target_resource,
        status=status,
        payload_json=json.dumps(payload or {}, default=str),
        result_json=json.dumps(result or {}, default=str),
    )
    db.add(receipt)
    return receipt
