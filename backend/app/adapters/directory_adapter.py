from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.audit_adapter import new_operation_id, record_audit_event
from app.models.employees import Employee, OnboardingRecord, Project, ProjectAssignment
from app.schemas import OnboardingUpdateRequest


def list_employees(
    db: Session,
    *,
    department_id: str | None = None,
    role: str | None = None,
    emp_status: str | None = None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[Employee]:
    stmt = select(Employee).order_by(Employee.employee_code)
    if department_id:
        stmt = stmt.where(Employee.department_id == department_id)
    if role:
        stmt = stmt.where(Employee.role == role)
    if emp_status:
        stmt = stmt.where(Employee.status == emp_status)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            Employee.full_name.ilike(like)
            | Employee.email.ilike(like)
            | Employee.employee_code.ilike(like)
        )
    return list(db.scalars(stmt.offset(offset).limit(limit)).all())


def get_employee_projects(db: Session, employee_id: str) -> list[dict[str, object]]:
    rows = db.execute(
        select(ProjectAssignment, Project)
        .join(Project, ProjectAssignment.project_id == Project.id)
        .where(ProjectAssignment.employee_id == employee_id)
    ).all()
    return [
        {
            "project_code": proj.code,
            "project_name": proj.name,
            "assignment_role": assign.assignment_role,
            "allocated_pct": assign.allocated_pct,
        }
        for assign, proj in rows
    ]


def update_onboarding_record(
    db: Session,
    *,
    actor: Employee,
    target_employee_id: str,
    payload: OnboardingUpdateRequest,
    commit: bool = True,
) -> OnboardingRecord:
    record = db.scalar(
        select(OnboardingRecord).where(
            OnboardingRecord.employee_id == target_employee_id
        )
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Onboarding record not found.",
        )
    if record.version != payload.expected_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Stale onboarding record version: expected {payload.expected_version}, "
                f"current is {record.version}."
            ),
        )

    if payload.status is not None:
        record.status = payload.status
    if payload.laptop_provisioned is not None:
        record.laptop_provisioned = payload.laptop_provisioned
    if payload.accounts_provisioned is not None:
        record.accounts_provisioned = payload.accounts_provisioned
    if payload.policy_acknowledged is not None:
        record.policy_acknowledged = payload.policy_acknowledged
    record.version += 1

    op_id = new_operation_id("onb")
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="onboarding.update",
        resource_type="onboarding_record",
        resource_id=record.id,
        outcome="success",
        operation_id=op_id,
        details={"target_employee_id": target_employee_id, "version": record.version},
    )
    if commit:
        db.commit()
        db.refresh(record)
    return record
