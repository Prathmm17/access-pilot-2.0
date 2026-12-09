from datetime import datetime, timezone
import uuid
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.audit_adapter import (
    new_operation_id,
    record_action_receipt,
    record_audit_event,
)
from app.models.employees import Employee
from app.models.hr_it import ITTicket, TicketHistory
from app.models.systems import ServiceHealth
from app.schemas import ServiceHealthUpdateRequest, TicketCreate, TicketUpdate


def create_it_ticket(
    db: Session,
    *,
    requester: Employee,
    payload: TicketCreate,
    commit: bool = True,
) -> ITTicket:
    op_id = new_operation_id("tkt")
    ticket_code = f"NXR-TKT-{uuid.uuid4().hex[:6].upper()}"
    ticket = ITTicket(
        ticket_code=ticket_code,
        operation_id=op_id,
        requester_id=requester.id,
        category=payload.category,
        priority=payload.priority,
        status="open",
        title=payload.title,
        description=payload.description,
    )
    db.add(ticket)
    db.flush()

    history = TicketHistory(
        ticket_id=ticket.id,
        actor_id=requester.id,
        event_type="created",
        from_status=None,
        to_status="open",
        note="Ticket created via AccessPilot Helpdesk API.",
    )
    db.add(history)

    record_action_receipt(
        db,
        operation_id=op_id,
        adapter_name="nexora_itsm_adapter",
        action_name="create_it_ticket",
        target_resource=f"ticket:{ticket.ticket_code}",
        status="succeeded",
        payload=payload.model_dump(mode="json"),
        result={"ticket_id": ticket.id, "ticket_code": ticket.ticket_code},
    )
    record_audit_event(
        db,
        actor_id=requester.id,
        actor_role=requester.role,
        action="ticket.create",
        resource_type="it_ticket",
        resource_id=ticket.id,
        outcome="success",
        operation_id=op_id,
        details={"ticket_code": ticket.ticket_code, "priority": payload.priority},
    )
    if commit:
        db.commit()
        db.refresh(ticket)
    return ticket


def update_it_ticket(
    db: Session,
    *,
    actor: Employee,
    ticket_id: str,
    payload: TicketUpdate,
    commit: bool = True,
) -> ITTicket:
    ticket = db.get(ITTicket, ticket_id)
    if ticket is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="IT ticket not found.",
        )

    if ticket.version != payload.expected_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Stale ticket version: expected {payload.expected_version}, "
                f"current is {ticket.version}."
            ),
        )

    prev_status = ticket.status
    if payload.status is not None:
        ticket.status = payload.status
    if payload.priority is not None:
        ticket.priority = payload.priority
    if payload.assignee_id is not None:
        assignee = db.get(Employee, payload.assignee_id)
        if assignee is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Assignee employee not found.",
            )
        ticket.assignee_id = assignee.id

    ticket.version += 1
    history = TicketHistory(
        ticket_id=ticket.id,
        actor_id=actor.id,
        event_type="updated",
        from_status=prev_status,
        to_status=ticket.status,
        note=payload.note,
    )
    db.add(history)

    op_id = new_operation_id("tktupd")
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="ticket.update",
        resource_type="it_ticket",
        resource_id=ticket.id,
        outcome="success",
        operation_id=op_id,
        details={"from": prev_status, "to": ticket.status, "version": ticket.version},
    )
    if commit:
        db.commit()
        db.refresh(ticket)
    return ticket


def update_service_health(
    db: Session,
    *,
    actor: Employee,
    service_name: str,
    payload: ServiceHealthUpdateRequest,
    commit: bool = True,
) -> ServiceHealth:
    svc = db.scalar(
        select(ServiceHealth).where(ServiceHealth.service_name == service_name)
    )
    if svc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Service '{service_name}' not found.",
        )
    if svc.version != payload.expected_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Stale service health version: expected {payload.expected_version}, "
                f"current is {svc.version}."
            ),
        )

    svc.status = payload.status
    svc.latency_ms = payload.latency_ms
    svc.checked_at = datetime.now(timezone.utc)
    svc.version += 1

    op_id = new_operation_id("svch")
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="service_health.update",
        resource_type="service_health",
        resource_id=svc.service_name,
        outcome="success",
        operation_id=op_id,
        details={"status": svc.status, "latency_ms": svc.latency_ms},
    )
    if commit:
        db.commit()
        db.refresh(svc)
    return svc
