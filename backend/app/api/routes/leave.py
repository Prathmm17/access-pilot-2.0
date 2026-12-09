from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.hr_leave_adapter import submit_leave_request
from app.core.failure_injection import (
    FailureMode,
    maybe_raise_injected_failure,
    resolve_test_failure_mode,
)
from app.core.idempotency import check_idempotency, save_idempotency
from app.core.security import get_current_employee
from app.db.session import get_db
from app.models.employees import Employee
from app.models.hr_it import LeaveBalance, LeaveRequest
from app.schemas import (
    LeaveBalanceOut,
    LeaveRequestCreate,
    LeaveRequestCreateResult,
    LeaveRequestOut,
)

router = APIRouter(prefix="/api/v1/leave", tags=["leave"])


def _resolve_scoped_employee_ids(db: Session, current_user: Employee) -> set[str] | None:
    if current_user.role in {"hr_admin", "auditor"}:
        return None
    if current_user.role == "manager":
        report_ids = set(
            db.scalars(
                select(Employee.id).where(Employee.manager_id == current_user.id)
            ).all()
        )
        report_ids.add(current_user.id)
        return report_ids
    return {current_user.id}


@router.get("/balances", response_model=list[LeaveBalanceOut])
def get_leave_balances(
    employee_id: str | None = None,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[LeaveBalanceOut]:
    allowed_ids = _resolve_scoped_employee_ids(db, current_user)
    target_id = employee_id or current_user.id
    if allowed_ids is not None and target_id not in allowed_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to view target employee leave balance.",
        )

    stmt = (
        select(LeaveBalance)
        .where(LeaveBalance.employee_id == target_id)
        .order_by(LeaveBalance.year.desc(), LeaveBalance.leave_type)
    )
    return [LeaveBalanceOut.model_validate(b) for b in db.scalars(stmt).all()]


@router.get("/requests", response_model=list[LeaveRequestOut])
def get_leave_requests(
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[LeaveRequestOut]:
    allowed_ids = _resolve_scoped_employee_ids(db, current_user)
    stmt = select(LeaveRequest).order_by(LeaveRequest.created_at.desc())
    if allowed_ids is not None:
        stmt = stmt.where(LeaveRequest.employee_id.in_(allowed_ids))
    return [LeaveRequestOut.model_validate(r) for r in db.scalars(stmt).all()]


@router.post(
    "/requests",
    response_model=LeaveRequestCreateResult,
    status_code=status.HTTP_201_CREATED,
)
def create_leave_request(
    payload: LeaveRequestCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    current_user: Employee = Depends(get_current_employee),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
):
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")

    endpoint = "POST:/api/v1/leave/requests"
    req_hash, cached = check_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if cached is not None:
        return JSONResponse(status_code=cached["status_code"], content=cached["body"])

    leave_req, approval = submit_leave_request(
        db, employee=current_user, payload=payload, commit=False
    )
    result = LeaveRequestCreateResult(
        leave_request=LeaveRequestOut.model_validate(leave_req),
        approval_request_id=approval.id,
        operation_id=leave_req.operation_id,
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
    db.refresh(leave_req)
    db.refresh(approval)
    return result
