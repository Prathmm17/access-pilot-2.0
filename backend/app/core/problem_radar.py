"""Module 4 — Problem Radar: scheduled detection of operational & security risks into deduplicated agent jobs."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from typing import Any
import uuid
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.audit_adapter import new_operation_id, record_audit_event
from app.models.employees import Employee, OnboardingRecord
from app.models.governance import PermissionGrant
from app.models.hr_it import ITTicket
from app.models.intelligence import RadarAlertJob
from app.models.systems import IncidentLog, ServiceHealth


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _fingerprint(category: str, subject_type: str, subject_id: str) -> str:
    raw = f"{category}:{subject_type}:{subject_id}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _upsert_radar_job(
    db: Session,
    *,
    category: str,
    severity: str,
    subject_type: str,
    subject_id: str,
    title: str,
    summary: str,
    recommended_workflow: str,
    evidence: dict[str, Any],
    created_jobs: list[dict[str, Any]],
    deduplicated_jobs: list[dict[str, Any]],
) -> None:
    fp = _fingerprint(category, subject_type, subject_id)
    now = datetime.now(timezone.utc)
    existing = db.scalar(
        select(RadarAlertJob).where(
            RadarAlertJob.dedup_fingerprint == fp,
            RadarAlertJob.status.in_(["open", "dispatched"]),
        )
    )
    if existing is not None:
        existing.detection_count += 1
        existing.last_detected_at = now
        existing.evidence_json = json.dumps(evidence, default=str)
        deduplicated_jobs.append(
            {
                "job_code": existing.job_code,
                "category": category,
                "severity": existing.severity,
                "detection_count": existing.detection_count,
                "deduplicated": True,
                "subject": f"{subject_type}:{subject_id}",
            }
        )
        return

    job = RadarAlertJob(
        job_code=f"RAD-{uuid.uuid4().hex[:8].upper()}",
        category=category,
        severity=severity,
        dedup_fingerprint=fp,
        subject_type=subject_type,
        subject_id=subject_id,
        title=title[:200],
        summary=summary,
        recommended_workflow=recommended_workflow,
        evidence_json=json.dumps({**evidence, "requires_hitl_approval": True}, default=str),
        detection_count=1,
        status="open",
        first_detected_at=now,
        last_detected_at=now,
    )
    db.add(job)
    db.flush()
    created_jobs.append(
        {
            "job_code": job.job_code,
            "category": category,
            "severity": severity,
            "detection_count": 1,
            "deduplicated": False,
            "subject": f"{subject_type}:{subject_id}",
            "recommended_workflow": recommended_workflow,
        }
    )


def run_problem_radar_scan(
    db: Session,
    *,
    triggered_by: Employee | None = None,
    expiry_window_hours: int = 72,
    onboarding_window_days: int = 21,
) -> dict[str, Any]:
    """Scan Nexora state across 4 risk detectors and upsert deduplicated RadarAlertJobs.

    Never auto-executes mutations or bypasses TrueForge/HITL approvals.
    """
    now = datetime.now(timezone.utc)
    today = date.today()
    created_jobs: list[dict[str, Any]] = []
    deduplicated_jobs: list[dict[str, Any]] = []

    # 1. Expiring temporary permissions
    expiry_cutoff = now + timedelta(hours=expiry_window_hours)
    expiring = list(
        db.scalars(
            select(PermissionGrant).where(
                PermissionGrant.status == "active",
                PermissionGrant.is_temporary.is_(True),
                PermissionGrant.expires_at.is_not(None),
            )
        ).all()
    )
    for grant in expiring:
        if grant.expires_at and _utc(grant.expires_at) <= expiry_cutoff:
            emp = db.get(Employee, grant.employee_id)
            already_expired = _utc(grant.expires_at) <= now
            _upsert_radar_job(
                db,
                category="expiring_permission",
                severity="high" if already_expired else "medium",
                subject_type="permission_grant",
                subject_id=grant.id,
                title=(
                    f"Expired temporary access still active: {grant.resource_id} ({emp.employee_code if emp else grant.employee_id})"
                    if already_expired
                    else f"Temporary access expiring soon: {grant.resource_id} ({emp.employee_code if emp else grant.employee_id})"
                ),
                summary=(
                    f"Temporary {grant.permission_level} grant on {grant.resource_id} expired at {grant.expires_at.isoformat()} and remains active."
                    if already_expired
                    else f"Temporary {grant.permission_level} grant on {grant.resource_id} expires at {grant.expires_at.isoformat()}."
                ),
                recommended_workflow="access_management",
                evidence={
                    "grant_id": grant.id,
                    "employee_code": emp.employee_code if emp else None,
                    "resource_type": grant.resource_type,
                    "resource_id": grant.resource_id,
                    "expires_at": grant.expires_at.isoformat(),
                    "already_expired": already_expired,
                },
                created_jobs=created_jobs,
                deduplicated_jobs=deduplicated_jobs,
            )

    # 2. Inactive employees holding active access
    inactive_grants = db.execute(
        select(PermissionGrant, Employee)
        .join(Employee, PermissionGrant.employee_id == Employee.id)
        .where(
            PermissionGrant.status == "active",
            Employee.status != "active",
        )
    ).all()
    for grant, emp in inactive_grants:
        _upsert_radar_job(
            db,
            category="inactive_employee_access",
            severity="high",
            subject_type="permission_grant",
            subject_id=grant.id,
            title=f"Inactive ({emp.status}) employee {emp.employee_code} holds active access to {grant.resource_id}",
            summary=f"Employee {emp.full_name} ({emp.employee_code}) has status '{emp.status}' but retains active {grant.permission_level} grant on {grant.resource_id}. Recommend HITL-approved revocation.",
            recommended_workflow="access_management",
            evidence={
                "grant_id": grant.id,
                "employee_code": emp.employee_code,
                "employee_status": emp.status,
                "resource_id": grant.resource_id,
                "permission_level": grant.permission_level,
            },
            created_jobs=created_jobs,
            deduplicated_jobs=deduplicated_jobs,
        )

    # 3. Upcoming / incomplete onboarding
    onb_cutoff = today + timedelta(days=onboarding_window_days)
    upcoming_onb = db.execute(
        select(OnboardingRecord, Employee)
        .join(Employee, OnboardingRecord.employee_id == Employee.id)
        .where(OnboardingRecord.status == "in_progress")
    ).all()
    for rec, emp in upcoming_onb:
        if rec.target_date <= onb_cutoff and (not rec.laptop_provisioned or not rec.accounts_provisioned or not rec.policy_acknowledged):
            missing = [
                f
                for f, done in [
                    ("laptop_provisioned", rec.laptop_provisioned),
                    ("accounts_provisioned", rec.accounts_provisioned),
                    ("policy_acknowledged", rec.policy_acknowledged),
                ]
                if not done
            ]
            _upsert_radar_job(
                db,
                category="upcoming_onboarding",
                severity="medium",
                subject_type="onboarding_record",
                subject_id=emp.employee_code,
                title=f"Upcoming onboarding incomplete for {emp.employee_code} (target {rec.target_date.isoformat()})",
                summary=f"{emp.full_name} ({emp.employee_code}) has pending onboarding items: {', '.join(missing)}.",
                recommended_workflow="employee_onboarding",
                evidence={
                    "employee_code": emp.employee_code,
                    "target_date": rec.target_date.isoformat(),
                    "missing_items": missing,
                },
                created_jobs=created_jobs,
                deduplicated_jobs=deduplicated_jobs,
            )

    # 4. Repeated IT complaints & degraded services
    open_tickets = list(
        db.scalars(
            select(ITTicket).where(ITTicket.status.in_(["open", "in_progress", "pending_approval"]))
        ).all()
    )
    by_cat: dict[str, list[ITTicket]] = defaultdict(list)
    for t in open_tickets:
        by_cat[t.category].append(t)

    degraded = list(db.scalars(select(ServiceHealth).where(ServiceHealth.status != "healthy")).all())
    open_incidents = list(db.scalars(select(IncidentLog).where(IncidentLog.status != "resolved")).all())
    for cat, items in by_cat.items():
        if len(items) >= 2 or (degraded and cat == "vpn_network"):
            codes = sorted([t.ticket_code for t in items])
            _upsert_radar_job(
                db,
                category="repeated_it_complaints",
                severity="high" if degraded else "medium",
                subject_type="ticket_cluster",
                subject_id=cat,
                title=f"Repeated IT complaints in category '{cat}' ({len(items)} active tickets)",
                summary=f"Detected {len(items)} open tickets ({', '.join(codes[:5])}); correlated degraded services: {[s.service_name for s in degraded]}.",
                recommended_workflow="incident_resolution",
                evidence={
                    "category": cat,
                    "ticket_codes": codes,
                    "ticket_count": len(items),
                    "degraded_services": [s.service_name for s in degraded],
                    "open_incidents": [i.incident_code for i in open_incidents],
                },
                created_jobs=created_jobs,
                deduplicated_jobs=deduplicated_jobs,
            )

    op_id = new_operation_id("radar")
    record_audit_event(
        db,
        actor_id=triggered_by.id if triggered_by else None,
        actor_role=triggered_by.role if triggered_by else "scheduler",
        action="problem_radar.scan",
        resource_type="radar_alert_jobs",
        resource_id="nexora_environment",
        outcome="success",
        operation_id=op_id,
        details={
            "created_count": len(created_jobs),
            "deduplicated_count": len(deduplicated_jobs),
        },
    )
    db.commit()

    return {
        "operation_id": op_id,
        "scanned_at": now.isoformat(),
        "created_count": len(created_jobs),
        "deduplicated_count": len(deduplicated_jobs),
        "created_jobs": created_jobs,
        "deduplicated_jobs": deduplicated_jobs,
        "auto_bypass_blocked": True,
    }


def list_radar_jobs(
    db: Session,
    *,
    category: str | None = None,
    status_filter: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    stmt = select(RadarAlertJob).order_by(RadarAlertJob.last_detected_at.desc())
    if category:
        stmt = stmt.where(RadarAlertJob.category == category)
    if status_filter:
        stmt = stmt.where(RadarAlertJob.status == status_filter)
    rows = list(db.scalars(stmt.limit(max(1, min(limit, 100)))).all())
    return [
        {
            "id": r.id,
            "job_code": r.job_code,
            "category": r.category,
            "severity": r.severity,
            "dedup_fingerprint": r.dedup_fingerprint,
            "subject_type": r.subject_type,
            "subject_id": r.subject_id,
            "title": r.title,
            "summary": r.summary,
            "recommended_workflow": r.recommended_workflow,
            "evidence": json.loads(r.evidence_json or "{}"),
            "detection_count": r.detection_count,
            "status": r.status,
            "queued_trueforge_session_id": r.queued_trueforge_session_id,
            "first_detected_at": r.first_detected_at.isoformat(),
            "last_detected_at": r.last_detected_at.isoformat(),
        }
        for r in rows
    ]


def mark_radar_job_dispatched(
    db: Session,
    *,
    job_id_or_code: str,
    trueforge_session_id: str,
    actor: Employee,
) -> dict[str, Any]:
    job = db.get(RadarAlertJob, job_id_or_code) or db.scalar(
        select(RadarAlertJob).where(RadarAlertJob.job_code == job_id_or_code)
    )
    if job is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Radar job '{job_id_or_code}' not found.",
        )
    job.status = "dispatched"
    job.queued_trueforge_session_id = trueforge_session_id
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="problem_radar.dispatch",
        resource_type="radar_alert_job",
        resource_id=job.job_code,
        outcome="success",
        details={"trueforge_session_id": trueforge_session_id},
    )
    db.commit()
    return {
        "job_code": job.job_code,
        "status": job.status,
        "queued_trueforge_session_id": job.queued_trueforge_session_id,
    }
