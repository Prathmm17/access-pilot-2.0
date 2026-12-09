from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.itsm_adapter import update_service_health
from app.core.failure_injection import (
    FailureMode,
    maybe_raise_injected_failure,
    resolve_test_failure_mode,
)
from app.core.rbac import require_roles
from app.core.security import get_current_employee
from app.db.session import get_db
from app.models.employees import Employee
from app.models.systems import IncidentLog, ServiceHealth
from app.schemas import IncidentOut, ServiceHealthOut, ServiceHealthUpdateRequest

router = APIRouter(prefix="/api/v1/services", tags=["services"])


@router.get("/health", response_model=list[ServiceHealthOut])
def list_service_health(
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[ServiceHealthOut]:
    rows = db.scalars(
        select(ServiceHealth).order_by(ServiceHealth.service_name)
    ).all()
    return [ServiceHealthOut.model_validate(s) for s in rows]


@router.get("/incidents", response_model=list[IncidentOut])
def list_incidents(
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[IncidentOut]:
    rows = db.scalars(
        select(IncidentLog).order_by(IncidentLog.started_at.desc())
    ).all()
    return [IncidentOut.model_validate(i) for i in rows]


@router.patch("/health/{service_name}", response_model=ServiceHealthOut)
def patch_service_health(
    service_name: str,
    payload: ServiceHealthUpdateRequest,
    current_user: Employee = Depends(require_roles("it_admin")),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
) -> ServiceHealthOut:
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")
    svc = update_service_health(
        db, actor=current_user, service_name=service_name, payload=payload
    )
    return ServiceHealthOut.model_validate(svc)
