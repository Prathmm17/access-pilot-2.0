from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.itsm_adapter import create_it_ticket, update_it_ticket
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
from app.models.hr_it import ITTicket, TicketHistory
from app.schemas import TicketCreate, TicketHistoryOut, TicketOut, TicketUpdate

router = APIRouter(prefix="/api/v1/tickets", tags=["tickets"])


def _assert_ticket_read_access(actor: Employee, ticket: ITTicket) -> None:
    if actor.role in {"it_admin", "hr_admin", "auditor"}:
        return
    if ticket.requester_id == actor.id or ticket.assignee_id == actor.id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Insufficient permissions to view this ticket.",
    )


@router.get("", response_model=list[TicketOut])
def list_tickets(
    ticket_status: str | None = None,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[TicketOut]:
    stmt = select(ITTicket).order_by(ITTicket.created_at.desc())
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        stmt = stmt.where(
            (ITTicket.requester_id == current_user.id)
            | (ITTicket.assignee_id == current_user.id)
        )
    if ticket_status:
        stmt = stmt.where(ITTicket.status == ticket_status)
    return [TicketOut.model_validate(t) for t in db.scalars(stmt).all()]


@router.get("/{ticket_id}", response_model=TicketOut)
def get_ticket(
    ticket_id: str,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> TicketOut:
    ticket = db.get(ITTicket, ticket_id)
    if ticket is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found."
        )
    _assert_ticket_read_access(current_user, ticket)
    return TicketOut.model_validate(ticket)


@router.get("/{ticket_id}/history", response_model=list[TicketHistoryOut])
def get_ticket_history(
    ticket_id: str,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[TicketHistoryOut]:
    ticket = db.get(ITTicket, ticket_id)
    if ticket is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found."
        )
    _assert_ticket_read_access(current_user, ticket)
    rows = db.scalars(
        select(TicketHistory)
        .where(TicketHistory.ticket_id == ticket.id)
        .order_by(TicketHistory.created_at.asc())
    ).all()
    return [TicketHistoryOut.model_validate(h) for h in rows]


@router.post("", response_model=TicketOut, status_code=status.HTTP_201_CREATED)
def post_ticket(
    payload: TicketCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    current_user: Employee = Depends(get_current_employee),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
):
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")

    endpoint = "POST:/api/v1/tickets"
    req_hash, cached = check_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        payload=payload.model_dump(mode="json"),
    )
    if cached is not None:
        return JSONResponse(status_code=cached["status_code"], content=cached["body"])

    ticket = create_it_ticket(
        db, requester=current_user, payload=payload, commit=False
    )
    out = TicketOut.model_validate(ticket)
    save_idempotency(
        db,
        idempotency_key=idempotency_key,
        actor_id=current_user.id,
        endpoint=endpoint,
        request_hash=req_hash,
        status_code=status.HTTP_201_CREATED,
        response_body=out.model_dump(mode="json"),
    )
    db.commit()
    db.refresh(ticket)
    return out


@router.patch("/{ticket_id}", response_model=TicketOut)
def patch_ticket(
    ticket_id: str,
    payload: TicketUpdate,
    current_user: Employee = Depends(require_roles("it_admin", "hr_admin")),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
) -> TicketOut:
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")
    ticket = update_it_ticket(
        db, actor=current_user, ticket_id=ticket_id, payload=payload
    )
    return TicketOut.model_validate(ticket)
