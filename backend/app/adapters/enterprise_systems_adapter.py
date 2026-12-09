from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.audit_adapter import (
    new_operation_id,
    record_action_receipt,
    record_audit_event,
)
from app.models.employees import Employee
from app.models.governance import ApprovalRequest, PermissionGrant
from app.models.systems import InternalDashboard, RepoWorkspace, SlackChannel
from app.schemas import PermissionRequestCreate


def _verify_resource_exists(
    db: Session, resource_type: str, resource_id: str
) -> None:
    if resource_type == "repo":
        exists = db.scalar(
            select(RepoWorkspace.id).where(RepoWorkspace.slug == resource_id)
        )
    elif resource_type == "slack_channel":
        exists = db.scalar(
            select(SlackChannel.id).where(SlackChannel.channel_name == resource_id)
        )
    elif resource_type == "dashboard":
        exists = db.scalar(
            select(InternalDashboard.id).where(InternalDashboard.slug == resource_id)
        )
    else:
        exists = resource_id

    if exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Target {resource_type} '{resource_id}' not found in Nexora catalog.",
        )


def request_permission_grant(
    db: Session,
    *,
    requester: Employee,
    payload: PermissionRequestCreate,
    commit: bool = True,
) -> tuple[PermissionGrant, ApprovalRequest]:
    _verify_resource_exists(db, payload.resource_type, payload.resource_id)

    if requester.status != "active":
        record_audit_event(
            db,
            actor_id=requester.id,
            actor_role=requester.role,
            action="permission.request.denied",
            resource_type=payload.resource_type,
            resource_id=payload.resource_id,
            outcome="denied",
            operation_id=new_operation_id("perm"),
            details={"reason": f"Employee status '{requester.status}' ineligible for new access"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Employee status '{requester.status}' is not eligible for new access requests.",
        )

    if payload.permission_level == "admin" and not payload.is_temporary:
        record_audit_event(
            db,
            actor_id=requester.id,
            actor_role=requester.role,
            action="permission.request.denied",
            resource_type=payload.resource_type,
            resource_id=payload.resource_id,
            outcome="denied",
            operation_id=new_operation_id("perm"),
            details={"reason": "POL-IT-ACCESS prohibits permanent standing admin grants"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Least-privilege policy (POL-IT-ACCESS) denies permanent standing admin access; request temporary scoped access with duration_hours.",
        )

    if payload.is_temporary and payload.duration_hours is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Temporary access requests require duration_hours.",
        )

    existing_active = db.scalar(
        select(PermissionGrant).where(
            PermissionGrant.employee_id == requester.id,
            PermissionGrant.resource_type == payload.resource_type,
            PermissionGrant.resource_id == payload.resource_id,
            PermissionGrant.permission_level == payload.permission_level,
            PermissionGrant.status.in_(["pending_approval", "active"]),
        )
    )
    if existing_active is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active or pending permission grant already exists for this resource.",
        )

    op_id = new_operation_id("perm")
    expires_at = (
        datetime.now(timezone.utc) + timedelta(hours=payload.duration_hours)
        if payload.is_temporary and payload.duration_hours
        else None
    )

    grant = PermissionGrant(
        operation_id=op_id,
        employee_id=requester.id,
        resource_type=payload.resource_type,
        resource_id=payload.resource_id,
        permission_level=payload.permission_level,
        is_temporary=payload.is_temporary,
        expires_at=expires_at,
        status="pending_approval",
        justification=payload.justification,
    )
    db.add(grant)
    db.flush()

    approval = ApprovalRequest(
        operation_id=new_operation_id("appr"),
        target_type="permission_grant",
        target_id=grant.id,
        requester_id=requester.id,
        required_role="it_admin",
        status="pending",
    )
    db.add(approval)
    db.flush()

    record_action_receipt(
        db,
        operation_id=op_id,
        adapter_name=f"nexora_{payload.resource_type}_adapter",
        action_name="request_permission_grant",
        target_resource=f"{payload.resource_type}:{payload.resource_id}",
        status="pending_approval",
        payload=payload.model_dump(mode="json"),
        result={"grant_id": grant.id, "approval_id": approval.id},
    )
    record_audit_event(
        db,
        actor_id=requester.id,
        actor_role=requester.role,
        action="permission.request",
        resource_type=payload.resource_type,
        resource_id=payload.resource_id,
        outcome="success",
        operation_id=op_id,
        details={"permission_level": payload.permission_level, "approval_id": approval.id},
    )
    if commit:
        db.commit()
        db.refresh(grant)
        db.refresh(approval)
    return grant, approval


def revoke_permission_grant(
    db: Session,
    *,
    actor: Employee,
    grant_id: str,
    reason: str,
    commit: bool = True,
) -> PermissionGrant:
    grant = db.get(PermissionGrant, grant_id)
    if grant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Permission grant not found.",
        )
    if grant.status == "revoked":
        return grant

    grant.status = "revoked"
    grant.version += 1

    op_id = new_operation_id("rev")
    record_action_receipt(
        db,
        operation_id=op_id,
        adapter_name=f"nexora_{grant.resource_type}_adapter",
        action_name="revoke_permission_grant",
        target_resource=f"{grant.resource_type}:{grant.resource_id}",
        status="succeeded",
        payload={"grant_id": grant.id, "reason": reason},
        result={"status": "revoked"},
    )
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="permission.revoke",
        resource_type=grant.resource_type,
        resource_id=grant.resource_id,
        outcome="success",
        operation_id=op_id,
        details={"grant_id": grant.id, "reason": reason},
    )
    if commit:
        db.commit()
        db.refresh(grant)
    return grant
