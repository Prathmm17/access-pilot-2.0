from fastapi import APIRouter, Depends, Header
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.workflow_adapter import decide_approval_request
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
from app.models.governance import ApprovalRequest
from app.schemas import ApprovalDecisionRequest, ApprovalOut

router = APIRouter(prefix="/api/v1/approvals", tags=["approvals"])


@router.get("", response_model=list[ApprovalOut])
def list_approvals(
    approval_status: str | None = None,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[ApprovalOut]:
    stmt = select(ApprovalRequest).order_by(ApprovalRequest.created_at.desc())
    if current_user.role in {"it_admin", "hr_admin", "auditor"}:
        pass
    elif current_user.role == "manager":
        report_ids = set(
            db.scalars(
                select(Employee.id).where(Employee.manager_id == current_user.id)
            ).all()
        )
        report_ids.add(current_user.id)
        stmt = stmt.where(ApprovalRequest.requester_id.in_(report_ids))
    else:
        stmt = stmt.where(ApprovalRequest.requester_id == current_user.id)

    if approval_status:
        stmt = stmt.where(ApprovalRequest.status == approval_status)
    return [ApprovalOut.model_validate(a) for a in db.scalars(stmt).all()]


@router.post("/{approval_id}/decision", response_model=ApprovalOut)
def decide_approval(
    approval_id: str,
    payload: ApprovalDecisionRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    current_user: Employee = Depends(require_roles("manager", "hr_admin", "it_admin")),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
):
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")

    endpoint = f"POST:/api/v1/approvals/{approval_id}/decision"
    req_hash, cached = check_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if cached is not None:
        return JSONResponse(status_code=cached["status_code"], content=cached["body"])

    approval = decide_approval_request(
        db, actor=current_user, approval_id=approval_id, payload=payload, commit=False
    )
    out = ApprovalOut.model_validate(approval)
    save_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        request_hash=req_hash,
        status_code=200,
        response_body=out.model_dump(mode="json"),
    )
    db.commit()
    db.refresh(approval)
    return out
