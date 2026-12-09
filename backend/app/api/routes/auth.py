from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.audit_adapter import new_operation_id, record_audit_event
from app.core.config import Settings, get_settings
from app.core.security import (
    create_access_token,
    get_current_employee,
    verify_password,
)
from app.db.session import get_db
from app.models.employees import Employee
from app.schemas import EmployeePublicOut, LoginRequest, LoginResponse

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
def login(
    payload: LoginRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> LoginResponse:
    employee = db.scalar(
        select(Employee).where(Employee.email == payload.email.strip().lower())
    )
    if employee is None or not verify_password(payload.password, employee.password_hash):
        record_audit_event(
            db,
            actor_id=employee.id if employee else None,
            actor_role=employee.role if employee else "anonymous",
            action="auth.login",
            resource_type="employee",
            resource_id=payload.email,
            outcome="denied",
            operation_id=new_operation_id("auth"),
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if employee.status == "offboarding":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is offboarding and cannot sign in.",
        )

    token = create_access_token(
        subject_id=employee.id,
        role=employee.role,
        employee_code=employee.employee_code,
        settings=settings,
    )
    record_audit_event(
        db,
        actor_id=employee.id,
        actor_role=employee.role,
        action="auth.login",
        resource_type="employee",
        resource_id=employee.id,
        outcome="success",
        operation_id=new_operation_id("auth"),
    )
    db.commit()

    return LoginResponse(
        access_token=token,
        expires_in_minutes=settings.jwt_expire_minutes,
        user=EmployeePublicOut.model_validate(employee),
    )


@router.get("/me", response_model=EmployeePublicOut)
def read_me(current_user: Employee = Depends(get_current_employee)) -> EmployeePublicOut:
    return EmployeePublicOut.model_validate(current_user)


@router.get("/environment")
def read_environment(settings: Settings = Depends(get_settings)) -> dict[str, object]:
    """Return non-secret environment mode flags so UI demo helpers strictly gate to synthetic dev/test."""
    return {
        "app_env": settings.app_env,
        "demo_controls_enabled": settings.is_local_dev_or_test,
        "company": "Nexora Technologies",
    }
