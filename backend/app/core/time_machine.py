"""Module 3 — Time Machine: action journals, before-state snapshots, safe compensating rollbacks."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any
import uuid
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.audit_adapter import new_operation_id, record_action_receipt, record_audit_event
from app.models.employees import Employee, OnboardingRecord
from app.models.governance import ApprovalRequest, PermissionGrant
from app.models.hr_it import ITTicket, LeaveBalance, LeaveRequest, TicketHistory
from app.models.intelligence import ActionJournalEntry
from app.models.systems import ServiceHealth


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def serialize_domain_record(record: Any) -> dict[str, Any]:
    """Extract JSON-safe snapshot of a mutable domain model for Time Machine rollback."""
    if isinstance(record, PermissionGrant):
        return {
            "id": record.id,
            "status": record.status,
            "permission_level": record.permission_level,
            "is_temporary": record.is_temporary,
            "version": record.version,
        }
    if isinstance(record, OnboardingRecord):
        return {
            "id": record.id,
            "status": record.status,
            "laptop_provisioned": record.laptop_provisioned,
            "accounts_provisioned": record.accounts_provisioned,
            "policy_acknowledged": record.policy_acknowledged,
            "checklist_json": record.checklist_json,
            "version": record.version,
        }
    if isinstance(record, LeaveRequest):
        return {
            "id": record.id,
            "status": record.status,
            "days_requested": record.days_requested,
            "leave_type": record.leave_type,
        }
    if isinstance(record, ServiceHealth):
        return {
            "id": record.id,
            "service_name": record.service_name,
            "status": record.status,
            "latency_ms": record.latency_ms,
            "uptime_pct": record.uptime_pct,
            "version": record.version,
        }
    if isinstance(record, ITTicket):
        return {
            "id": record.id,
            "ticket_code": record.ticket_code,
            "status": record.status,
            "priority": record.priority,
            "assignee_id": record.assignee_id,
            "version": record.version,
        }
    return {}


def record_action_journal(
    db: Session,
    *,
    operation_id: str,
    actor_id: str,
    action_name: str,
    target_table: str,
    target_id: str,
    before_state: dict[str, Any],
    after_state: dict[str, Any],
    before_version: int | None,
    after_version: int | None,
    is_compensable: bool,
    compensating_action: str | None = None,
    non_compensable_reason: str | None = None,
    trueforge_session_id: str | None = None,
    plan_code: str | None = None,
) -> ActionJournalEntry:
    entry = ActionJournalEntry(
        journal_code=f"TMJ-{uuid.uuid4().hex[:8].upper()}",
        operation_id=operation_id,
        trueforge_session_id=trueforge_session_id,
        plan_code=plan_code,
        actor_id=actor_id,
        action_name=action_name,
        target_table=target_table,
        target_id=target_id,
        before_state_json=json.dumps(before_state, default=str),
        after_state_json=json.dumps(after_state, default=str),
        before_version=before_version,
        after_version=after_version,
        is_compensable=is_compensable,
        compensating_action=compensating_action,
        non_compensable_reason=non_compensable_reason,
        status="applied" if is_compensable else "irreversible",
    )
    db.add(entry)
    db.flush()
    return entry


def _current_target_version(db: Session, target_table: str, target_id: str) -> tuple[bool, int | None, dict[str, Any]]:
    if target_table == "permission_grants":
        row = db.get(PermissionGrant, target_id)
        return (row is not None, row.version if row else None, serialize_domain_record(row) if row else {})
    if target_table == "service_health":
        row = db.get(ServiceHealth, target_id)
        return (row is not None, row.version if row else None, serialize_domain_record(row) if row else {})
    if target_table == "it_tickets":
        row = db.get(ITTicket, target_id)
        return (row is not None, row.version if row else None, serialize_domain_record(row) if row else {})
    if target_table == "onboarding_records":
        row = db.get(OnboardingRecord, target_id)
        return (row is not None, row.version if row else None, serialize_domain_record(row) if row else {})
    if target_table == "leave_requests":
        row = db.get(LeaveRequest, target_id)
        if row is None:
            return (False, None, {})
        bal = db.scalar(
            select(LeaveBalance).where(
                LeaveBalance.employee_id == row.employee_id,
                LeaveBalance.leave_type == row.leave_type,
                LeaveBalance.year == row.start_date.year,
            )
        )
        return (True, bal.version if bal else None, serialize_domain_record(row))
    return (False, None, {})


def propose_rollback(
    db: Session,
    *,
    session_id: str | None = None,
    plan_code: str | None = None,
    operation_id: str | None = None,
) -> dict[str, Any]:
    """Analyze completed action journals and classify compensable vs irreversible/conflicted operations."""
    stmt = select(ActionJournalEntry).order_by(ActionJournalEntry.created_at.desc())
    if operation_id:
        stmt = stmt.where(ActionJournalEntry.operation_id == operation_id)
    elif plan_code:
        stmt = stmt.where(ActionJournalEntry.plan_code == plan_code)
    elif session_id:
        stmt = stmt.where(ActionJournalEntry.trueforge_session_id == session_id)
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Specify session_id, plan_code, or operation_id to propose rollback.",
        )

    entries = list(db.scalars(stmt).all())
    compensable: list[dict[str, Any]] = []
    non_compensable: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []

    for entry in entries:
        if entry.status == "compensated":
            continue
        if not entry.is_compensable:
            non_compensable.append(
                {
                    "journal_code": entry.journal_code,
                    "operation_id": entry.operation_id,
                    "action_name": entry.action_name,
                    "reason": entry.non_compensable_reason or "Operation produces irreversible side effects.",
                }
            )
            continue

        exists, cur_ver, cur_state = _current_target_version(db, entry.target_table, entry.target_id)
        if not exists:
            non_compensable.append(
                {
                    "journal_code": entry.journal_code,
                    "operation_id": entry.operation_id,
                    "action_name": entry.action_name,
                    "reason": "Target record no longer exists.",
                }
            )
            continue

        if entry.after_version is not None and cur_ver != entry.after_version:
            conflicts.append(
                {
                    "journal_code": entry.journal_code,
                    "operation_id": entry.operation_id,
                    "action_name": entry.action_name,
                    "expected_version": entry.after_version,
                    "current_version": cur_ver,
                    "reason": "Concurrent modification detected; rollback blocked to avoid overwriting newer changes.",
                }
            )
            continue

        compensable.append(
            {
                "journal_code": entry.journal_code,
                "operation_id": entry.operation_id,
                "action_name": entry.action_name,
                "target_table": entry.target_table,
                "target_id": entry.target_id,
                "compensating_action": entry.compensating_action,
                "current_state": cur_state,
                "expected_restored_state": json.loads(entry.before_state_json or "{}"),
            }
        )

    return {
        "session_id": session_id,
        "plan_code": plan_code,
        "operation_id": operation_id,
        "total_journal_entries": len(entries),
        "compensable_actions": compensable,
        "non_compensable_actions": non_compensable,
        "concurrent_conflicts": conflicts,
        "requires_human_approval": True,
    }


def execute_rollback(
    db: Session,
    *,
    actor: Employee,
    journal_code: str,
    reason: str,
    commit: bool = True,
) -> dict[str, Any]:
    """Execute compensating operation for a single journal entry, verifying restored DB state."""
    entry = db.scalar(select(ActionJournalEntry).where(ActionJournalEntry.journal_code == journal_code))
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Journal '{journal_code}' not found.")
    if entry.status == "compensated":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Journal '{journal_code}' is already compensated.")
    if not entry.is_compensable:
        return {
            "journal_code": entry.journal_code,
            "status": "irreversible",
            "verified": False,
            "reason": entry.non_compensable_reason or "Operation cannot be automatically rolled back.",
        }

    exists, cur_ver, _ = _current_target_version(db, entry.target_table, entry.target_id)
    if not exists:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target record no longer exists for rollback.")
    if entry.after_version is not None and cur_ver != entry.after_version:
        entry.status = "rollback_blocked"
        db.flush()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Concurrent modification detected on {entry.target_table}:{entry.target_id} "
                f"(expected version {entry.after_version}, found {cur_ver}); rollback aborted."
            ),
        )

    before_state = json.loads(entry.before_state_json or "{}")
    after_state = json.loads(entry.after_state_json or "{}")
    rollback_op = new_operation_id("tmrb")
    verified = False
    restored_state: dict[str, Any] = {}
    irreversible_notes: list[str] = []

    if entry.target_table == "permission_grants":
        grant = db.get(PermissionGrant, entry.target_id)
        assert grant is not None
        if before_state.get("existed") is False:
            grant.status = "revoked"
            grant.version += 1
            for ap in db.scalars(select(ApprovalRequest).where(ApprovalRequest.target_type == "permission_grant", ApprovalRequest.target_id == grant.id, ApprovalRequest.status == "pending")).all():
                ap.status = "cancelled"
                ap.version += 1
        elif before_state.get("status"):
            grant.status = str(before_state["status"])
            grant.version += 1
        db.flush()
        db.refresh(grant)
        restored_state = serialize_domain_record(grant)
        expected = "revoked" if before_state.get("existed") is False else before_state.get("status")
        verified = grant.status == expected

    elif entry.target_table == "service_health":
        svc = db.get(ServiceHealth, entry.target_id)
        assert svc is not None
        svc.status = str(before_state["status"])
        svc.latency_ms = int(before_state["latency_ms"])
        svc.uptime_pct = float(before_state["uptime_pct"])
        svc.version += 1
        db.flush()
        db.refresh(svc)
        restored_state = serialize_domain_record(svc)
        verified = svc.status == before_state["status"] and svc.latency_ms == int(before_state["latency_ms"])

    elif entry.target_table == "it_tickets":
        tkt = db.get(ITTicket, entry.target_id)
        assert tkt is not None
        tkt.status = str(before_state["status"])
        tkt.priority = str(before_state["priority"])
        tkt.assignee_id = before_state.get("assignee_id")
        tkt.version += 1
        db.add(TicketHistory(ticket_id=tkt.id, actor_id=actor.id, action="time_machine_rollback", note=f"Time Machine rollback ({entry.journal_code}): {reason}"))
        db.flush()
        db.refresh(tkt)
        restored_state = serialize_domain_record(tkt)
        verified = tkt.status == before_state["status"] and tkt.priority == before_state["priority"]

    elif entry.target_table == "onboarding_records":
        rec = db.get(OnboardingRecord, entry.target_id)
        assert rec is not None
        rec.status = str(before_state["status"])
        rec.laptop_provisioned = bool(before_state["laptop_provisioned"])
        rec.accounts_provisioned = bool(before_state["accounts_provisioned"])
        rec.policy_acknowledged = bool(before_state["policy_acknowledged"])
        if before_state.get("checklist_json"):
            rec.checklist_json = str(before_state["checklist_json"])
        rec.version += 1
        created_grants = after_state.get("created_grant_ids", [])
        for gid in created_grants:
            g = db.get(PermissionGrant, gid)
            if g is not None and g.status == "active":
                g.status = "revoked"
                g.version += 1
        if after_state.get("created_grant_ids") is None and entry.action_name == "hr_provision_onboarding_resources":
            irreversible_notes.append("External workstation dispatch ticket/webhook artifacts remain audited.")
        db.flush()
        db.refresh(rec)
        restored_state = serialize_domain_record(rec)
        verified = (
            rec.status == before_state["status"]
            and rec.laptop_provisioned == bool(before_state["laptop_provisioned"])
            and rec.accounts_provisioned == bool(before_state["accounts_provisioned"])
        )

    elif entry.target_table == "leave_requests":
        lr = db.get(LeaveRequest, entry.target_id)
        assert lr is not None
        bal = db.scalar(
            select(LeaveBalance).where(
                LeaveBalance.employee_id == lr.employee_id,
                LeaveBalance.leave_type == lr.leave_type,
                LeaveBalance.year == lr.start_date.year,
            )
        )
        assert bal is not None
        if lr.status == "approved":
            bal.used_days = max(0.0, bal.used_days - lr.days_requested)
            bal.remaining_days += lr.days_requested
        elif lr.status == "pending":
            bal.pending_days = max(0.0, bal.pending_days - lr.days_requested)
            bal.remaining_days += lr.days_requested
        bal.version += 1
        lr.status = "cancelled"
        db.flush()
        db.refresh(lr)
        db.refresh(bal)
        restored_state = {"leave_request_status": lr.status, "remaining_days": bal.remaining_days}
        verified = lr.status == "cancelled"

    entry.status = "compensated" if verified else "failed"
    entry.compensated_operation_id = rollback_op
    entry.compensated_at = datetime.now(timezone.utc)

    record_action_receipt(
        db,
        operation_id=rollback_op,
        adapter_name="nexora_time_machine",
        action_name=f"rollback:{entry.action_name}",
        target_resource=f"{entry.target_table}:{entry.target_id}",
        status="compensated" if verified else "failed",
        payload={"journal_code": entry.journal_code, "reason": reason},
        result={"restored_state": restored_state, "verified": verified, "irreversible_notes": irreversible_notes},
    )
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="time_machine.rollback",
        resource_type=entry.target_table,
        resource_id=entry.target_id,
        outcome="success" if verified else "failed",
        operation_id=rollback_op,
        details={"journal_code": entry.journal_code, "reason": reason, "verified": verified},
    )
    if commit:
        db.commit()
    return {
        "journal_code": entry.journal_code,
        "rollback_operation_id": rollback_op,
        "status": entry.status,
        "verified": verified,
        "restored_state": restored_state,
        "irreversible_notes": irreversible_notes,
    }
