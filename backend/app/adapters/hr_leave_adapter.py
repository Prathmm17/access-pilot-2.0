from datetime import datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.audit_adapter import (
    new_operation_id,
    record_action_receipt,
    record_audit_event,
)
from app.models.employees import Employee
from app.models.governance import ApprovalRequest
from app.models.hr_it import LeaveBalance, LeaveRequest
from app.schemas import LeaveRequestCreate


def submit_leave_request(
    db: Session,
    *,
    employee: Employee,
    payload: LeaveRequestCreate,
    commit: bool = True,
) -> tuple[LeaveRequest, ApprovalRequest]:
    if payload.end_date < payload.start_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_date cannot be earlier than start_date.",
        )

    days_requested = float((payload.end_date - payload.start_date).days + 1)
    year = payload.start_date.year

    balance = db.scalar(
        select(LeaveBalance).where(
            LeaveBalance.employee_id == employee.id,
            LeaveBalance.leave_type == payload.leave_type,
            LeaveBalance.year == year,
        )
    )
    if balance is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No {payload.leave_type} leave balance record for year {year}.",
        )
    if balance.remaining_days < days_requested:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Insufficient {payload.leave_type} leave balance: "
                f"requested {days_requested}, remaining {balance.remaining_days}."
            ),
        )

    op_id = new_operation_id("leave")
    balance.pending_days += days_requested
    balance.remaining_days -= days_requested
    balance.version += 1

    leave_req = LeaveRequest(
        operation_id=op_id,
        employee_id=employee.id,
        leave_type=payload.leave_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        days_requested=days_requested,
        reason=payload.reason,
        status="pending",
    )
    db.add(leave_req)
    db.flush()

    required_role = "manager" if employee.manager_id else "hr_admin"
    approval = ApprovalRequest(
        operation_id=new_operation_id("appr"),
        target_type="leave_request",
        target_id=leave_req.id,
        requester_id=employee.id,
        required_role=required_role,
        status="pending",
    )
    db.add(approval)
    db.flush()

    record_action_receipt(
        db,
        operation_id=op_id,
        adapter_name="nexora_hris_leave_adapter",
        action_name="submit_leave_request",
        target_resource=f"leave_balance:{balance.id}",
        status="pending_approval",
        payload=payload.model_dump(mode="json"),
        result={"leave_request_id": leave_req.id, "approval_id": approval.id},
    )
    record_audit_event(
        db,
        actor_id=employee.id,
        actor_role=employee.role,
        action="leave.request",
        resource_type="leave_request",
        resource_id=leave_req.id,
        outcome="success",
        operation_id=op_id,
        details={"days_requested": days_requested, "approval_id": approval.id},
    )
    if commit:
        db.commit()
        db.refresh(leave_req)
        db.refresh(approval)
    return leave_req, approval


def settle_leave_decision(
    db: Session,
    *,
    leave_request_id: str,
    decision: str,
    approver: Employee,
) -> LeaveRequest:
    leave_req = db.get(LeaveRequest, leave_request_id)
    if leave_req is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Linked leave request not found.",
        )

    balance = db.scalar(
        select(LeaveBalance).where(
            LeaveBalance.employee_id == leave_req.employee_id,
            LeaveBalance.leave_type == leave_req.leave_type,
            LeaveBalance.year == leave_req.start_date.year,
        )
    )
    if balance is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Linked leave balance not found.",
        )

    balance.pending_days = max(0.0, balance.pending_days - leave_req.days_requested)
    if decision == "approved":
        balance.used_days += leave_req.days_requested
        leave_req.status = "approved"
    else:
        balance.remaining_days += leave_req.days_requested
        leave_req.status = "rejected"

    balance.version += 1
    leave_req.reviewer_id = approver.id
    leave_req.reviewed_at = datetime.now(timezone.utc)
    leave_req.version += 1
    return leave_req
