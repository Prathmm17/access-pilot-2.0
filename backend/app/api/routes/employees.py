from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.directory_adapter import (
    get_employee_projects,
    list_employees,
    update_onboarding_record,
)
from app.core.failure_injection import (
    FailureMode,
    maybe_raise_injected_failure,
    resolve_test_failure_mode,
)
from app.core.rbac import assert_can_view_employee_sensitive, require_roles
from app.core.security import get_current_employee
from app.db.session import get_db
from app.models.employees import Employee, OnboardingRecord
from app.schemas import (
    EmployeeDetailOut,
    EmployeePublicOut,
    OnboardingOut,
    OnboardingUpdateRequest,
)

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])


@router.get("", response_model=list[EmployeePublicOut])
def get_employees(
    department_id: str | None = None,
    role: str | None = None,
    emp_status: str | None = Query(default=None, alias="status"),
    search: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[EmployeePublicOut]:
    rows = list_employees(
        db,
        department_id=department_id,
        role=role,
        emp_status=emp_status,
        search=search,
        limit=limit,
        offset=offset,
    )
    return [EmployeePublicOut.model_validate(e) for e in rows]


@router.get("/{employee_id}", response_model=EmployeeDetailOut)
def get_employee_detail(
    employee_id: str,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> EmployeeDetailOut:
    target = db.get(Employee, employee_id)
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found."
        )
    assert_can_view_employee_sensitive(current_user, target)
    projects = get_employee_projects(db, target.id)
    base = EmployeePublicOut.model_validate(target).model_dump()
    return EmployeeDetailOut(**base, version=target.version, projects=projects)


@router.get("/{employee_id}/onboarding", response_model=OnboardingOut)
def get_employee_onboarding(
    employee_id: str,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> OnboardingOut:
    target = db.get(Employee, employee_id)
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found."
        )
    assert_can_view_employee_sensitive(current_user, target)
    rec = db.scalar(
        select(OnboardingRecord).where(OnboardingRecord.employee_id == target.id)
    )
    if rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Onboarding record not found for employee.",
        )
    return OnboardingOut.model_validate(rec)


@router.patch("/{employee_id}/onboarding", response_model=OnboardingOut)
def patch_employee_onboarding(
    employee_id: str,
    payload: OnboardingUpdateRequest,
    current_user: Employee = Depends(require_roles("hr_admin", "it_admin")),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
) -> OnboardingOut:
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")
    rec = update_onboarding_record(
        db,
        actor=current_user,
        target_employee_id=employee_id,
        payload=payload,
    )
    return OnboardingOut.model_validate(rec)
