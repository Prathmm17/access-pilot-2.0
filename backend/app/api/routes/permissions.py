from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.enterprise_systems_adapter import (
    request_permission_grant,
    revoke_permission_grant,
)
from app.core.failure_injection import (
    FailureMode,
    maybe_raise_injected_failure,
    resolve_test_failure_mode,
)
from app.core.idempotency import check_idempotency, save_idempotency
from app.core.rbac import require_roles
from app.core.security import get_current_employee
from app.db.session import get_db
from app.models.employees import Employee
from app.models.governance import PermissionGrant
from app.schemas import (
    PermissionGrantOut,
    PermissionMutationResult,
    PermissionRequestCreate,
)

router = APIRouter(prefix="/api/v1/permissions", tags=["permissions"])


@router.get("", response_model=list[PermissionGrantOut])
def list_permissions(
    employee_id: str | None = None,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[PermissionGrantOut]:
    stmt = select(PermissionGrant).order_by(PermissionGrant.created_at.desc())
    if current_user.role in {"it_admin", "auditor"}:
        if employee_id:
            stmt = stmt.where(PermissionGrant.employee_id == employee_id)
    else:
        if employee_id and employee_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions to view another employee's permissions.",
            )
        stmt = stmt.where(PermissionGrant.employee_id == current_user.id)
    return [PermissionGrantOut.model_validate(g) for g in db.scalars(stmt).all()]


@router.post(
    "/requests",
    response_model=PermissionMutationResult,
    status_code=status.HTTP_201_CREATED,
)
def create_permission_request(
    payload: PermissionRequestCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    current_user: Employee = Depends(get_current_employee),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
):
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")

    endpoint = "POST:/api/v1/permissions/requests"
    req_hash, cached = check_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if cached is not None:
        return JSONResponse(status_code=cached["status_code"], content=cached["body"])

    grant, approval = request_permission_grant(
        db, requester=current_user, payload=payload, commit=False
    )
    result = PermissionMutationResult(
        grant=PermissionGrantOut.model_validate(grant),
        approval_request_id=approval.id,
        operation_id=grant.operation_id,
    )
    body = result.model_dump(mode="json")
    save_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        request_hash=req_hash,
        status_code=status.HTTP_201_CREATED,
        response_body=body,
    )
    db.commit()
    db.refresh(grant)
    db.refresh(approval)
    return result


@router.post("/{grant_id}/revoke", response_model=PermissionGrantOut)
def post_revoke_permission(
    grant_id: str,
    reason: str = Query(default="Revoked by IT administrator", min_length=3),
    current_user: Employee = Depends(require_roles("it_admin")),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
) -> PermissionGrantOut:
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")
    grant = revoke_permission_grant(
        db, actor=current_user, grant_id=grant_id, reason=reason
    )
    return PermissionGrantOut.model_validate(grant)
