"""Module 5 — RootCause Intelligence: correlates tickets, timestamps, service health, error signatures & incident logs."""

from __future__ import annotations

from collections import defaultdict
import json
import re
from typing import Any
import uuid
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.audit_adapter import new_operation_id, record_audit_event
from app.models.employees import Employee
from app.models.governance import PolicyDocument
from app.models.hr_it import ITTicket, TicketHistory
from app.models.intelligence import RootCauseAnalysis
from app.models.systems import IncidentLog, ServiceHealth

ERROR_SIGNATURE_PATTERNS: list[tuple[str, re.Pattern[str], list[str]]] = [
    ("tls_handshake_pool_exhaustion", re.compile(r"\b(tls|handshake|packet loss|vpn)\b", re.IGNORECASE), ["vpn-concentrator"]),
    ("sso_mfa_token_latency", re.compile(r"\b(mfa|sso|otp|token|reset)\b", re.IGNORECASE), ["sso-gateway"]),
    ("ide_license_seat_pool", re.compile(r"\b(?:license|jetbrains|ide|license\s+seat|seat\s+pool)\b", re.IGNORECASE), ["nexora-git"]),
    ("workstation_provisioning_queue", re.compile(r"\b(laptop|hardware|onboarding|setup)\b", re.IGNORECASE), ["hris-portal"]),
]


ERROR_CODE_RE = re.compile(r"\b(ERR_[A-Z0-9_]{3,})\b")


def _extract_signatures(text: str, service_names: list[str] | None = None) -> list[str]:
    sigs: list[str] = []
    for name, rx, _ in ERROR_SIGNATURE_PATTERNS:
        if rx.search(text):
            sigs.append(name)
    for err_code in sorted(set(ERROR_CODE_RE.findall(text))):
        sigs.append(f"error_code:{err_code}")
    lowered = text.lower()
    for svc_name in service_names or []:
        if svc_name.lower() in lowered:
            sigs.append(f"service:{svc_name}")
    return sigs


def analyze_root_causes(
    db: Session,
    *,
    actor: Employee,
    focus_service: str | None = None,
    persist: bool = True,
) -> dict[str, Any]:
    """Correlate open tickets, worklogs, service health, incident logs, and POL-IT-INCIDENT.

    Explicitly separates `confirmed_causes` (backed by active incident + degraded service telemetry)
    from ranked `hypotheses` (pattern/cluster correlations). Never closes/merges tickets automatically.
    """
    services = list(db.scalars(select(ServiceHealth).order_by(ServiceHealth.service_name)).all())
    incidents = list(db.scalars(select(IncidentLog).order_by(IncidentLog.started_at.desc())).all())
    tickets = list(
        db.scalars(
            select(ITTicket)
            .where(ITTicket.status.in_(["open", "in_progress", "pending_approval"]))
            .order_by(ITTicket.created_at.desc())
        ).all()
    )
    histories = list(db.scalars(select(TicketHistory).order_by(TicketHistory.created_at.desc()).limit(50)).all())
    inc_pol = db.scalar(
        select(PolicyDocument).where(
            PolicyDocument.policy_code == "POL-IT-INCIDENT",
            PolicyDocument.is_active.is_(True),
        )
    )

    svc_by_name = {s.service_name: s for s in services}
    all_service_names = sorted(svc_by_name.keys())
    history_by_ticket: dict[str, list[TicketHistory]] = defaultdict(list)
    for h in histories:
        history_by_ticket[h.ticket_id].append(h)

    sig_tickets: dict[str, list[ITTicket]] = defaultdict(list)
    all_signatures: set[str] = set()
    for t in tickets:
        blob = " ".join(
            [t.title, t.description, t.category]
            + [h.note for h in history_by_ticket.get(t.id, [])]
        )
        sigs = _extract_signatures(blob, all_service_names)
        for sig in sigs:
            sig_tickets[sig].append(t)
            all_signatures.add(sig)
    for inc in incidents:
        for sig in _extract_signatures(f"{inc.service_name} {inc.summary}", all_service_names):
            all_signatures.add(sig)

    confirmed_causes: list[dict[str, Any]] = []
    hypotheses: list[dict[str, Any]] = []
    recommended_plan: list[dict[str, Any]] = []

    # Confirmed causes require active IncidentLog + degraded/outage ServiceHealth telemetry correlation
    confirmed_services: set[str] = set()
    confirmed_signatures: set[str] = set()
    correlated_ticket_codes_set: set[str] = set()
    for inc in incidents:
        svc = svc_by_name.get(inc.service_name)
        if focus_service and inc.service_name != focus_service:
            continue
        inc_sigs = _extract_signatures(f"{inc.service_name} {inc.summary}", all_service_names)
        related_tkts = []
        for s in inc_sigs:
            related_tkts.extend(sig_tickets.get(s, []))
        dedup_tkts = list({t.ticket_code: t for t in related_tkts}.values())
        is_confirmed = inc.status != "resolved" and svc is not None and svc.status != "healthy"
        if is_confirmed:
            assert svc is not None
            confirmed_services.add(svc.service_name)
            confirmed_signatures.update(inc_sigs)
            correlated_ticket_codes_set.update(t.ticket_code for t in dedup_tkts)
            confirmed_causes.append(
                {
                    "cause_type": "confirmed",
                    "confidence": 0.96,
                    "service_name": svc.service_name,
                    "service_status": svc.status,
                    "latency_ms": svc.latency_ms,
                    "uptime_pct": svc.uptime_pct,
                    "incident_code": inc.incident_code,
                    "severity": inc.severity,
                    "started_at": inc.started_at.isoformat(),
                    "summary": inc.summary,
                    "error_signatures": inc_sigs,
                    "correlated_tickets": [
                        {
                            "ticket_code": t.ticket_code,
                            "status": t.status,
                            "priority": t.priority,
                            "created_at": t.created_at.isoformat(),
                        }
                        for t in dedup_tkts
                    ],
                }
            )
            recommended_plan.append(
                {
                    "action": "remediate_service_and_tickets",
                    "target_service": svc.service_name,
                    "incident_code": inc.incident_code,
                    "tickets_to_update": [t.ticket_code for t in dedup_tkts],
                    "requires_human_approval": True,
                    "auto_close_blocked": True,
                }
            )

    # Ranked hypotheses for symptom clusters without confirmed active outage logs
    rank = 1
    for sig, linked_tkts in sig_tickets.items():
        if sig in confirmed_signatures:
            continue
        if sig.startswith("service:"):
            linked_svcs = [sig.split("service:", 1)[1]]
        elif sig.startswith("error_code:"):
            linked_svcs = []
        else:
            linked_svcs = next((svcs for s, _, svcs in ERROR_SIGNATURE_PATTERNS if s == sig), [])
        if any(s in confirmed_services for s in linked_svcs):
            continue
        if focus_service and focus_service not in linked_svcs:
            continue
        # Only raise a cluster hypothesis for shared signals or known service/signature patterns
        dedup_linked = list({t.ticket_code: t for t in linked_tkts}.values())
        if sig.startswith("error_code:") and len(dedup_linked) < 2:
            continue
        correlated_ticket_codes_set.update(t.ticket_code for t in dedup_linked)
        conf = min(0.84, round(0.48 + 0.12 * len(dedup_linked), 2))
        hypotheses.append(
            {
                "rank": rank,
                "cause_type": "hypothesis",
                "confidence": conf,
                "signature": sig,
                "suspected_services": linked_svcs,
                "ticket_count": len(dedup_linked),
                "correlated_tickets": [
                    {
                        "ticket_code": t.ticket_code,
                        "priority": t.priority,
                        "status": t.status,
                        "created_at": t.created_at.isoformat(),
                    }
                    for t in dedup_linked
                ],
                "missing_telemetry": "No active degraded ServiceHealth or open IncidentLog confirms infrastructure outage; inspect vendor/pool metrics before resolving.",
            }
        )
        rank += 1
        recommended_plan.append(
            {
                "action": "escalate_or_investigate_cluster",
                "signature": sig,
                "ticket_codes": [t.ticket_code for t in dedup_linked],
                "requires_human_approval": True,
                "auto_merge_blocked": True,
            }
        )

    uncorrelated_tickets = [
        {
            "ticket_code": t.ticket_code,
            "title": t.title,
            "category": t.category,
            "status": t.status,
            "reason": "No matching degraded service telemetry, active incident, or shared error signature.",
        }
        for t in tickets
        if t.ticket_code not in correlated_ticket_codes_set
    ]

    hypotheses.sort(key=lambda h: (-h["confidence"], h["rank"]))
    for idx, h in enumerate(hypotheses, start=1):
        h["rank"] = idx

    analysis_code = f"RCA-{uuid.uuid4().hex[:8].upper()}"
    correlated_svcs = [
        {"service_name": s.service_name, "status": s.status, "latency_ms": s.latency_ms}
        for s in services
        if not focus_service or s.service_name == focus_service
    ]
    correlated_ticket_codes = [t.ticket_code for t in tickets]

    if persist:
        db.add(
            RootCauseAnalysis(
                analysis_code=analysis_code,
                requester_id=actor.id,
                correlated_services_json=json.dumps(correlated_svcs, default=str),
                correlated_ticket_ids_json=json.dumps(correlated_ticket_codes, default=str),
                error_signatures_json=json.dumps(sorted(all_signatures), default=str),
                confirmed_causes_json=json.dumps(confirmed_causes, default=str),
                hypotheses_json=json.dumps(hypotheses, default=str),
                recommended_plan_json=json.dumps(recommended_plan, default=str),
            )
        )
        record_audit_event(
            db,
            actor_id=actor.id,
            actor_role=actor.role,
            action="root_cause.analyze",
            resource_type="root_cause_analysis",
            resource_id=analysis_code,
            outcome="success",
            operation_id=new_operation_id("rca"),
            details={
                "confirmed_count": len(confirmed_causes),
                "hypothesis_count": len(hypotheses),
            },
        )
        db.flush()

    return {
        "analysis_code": analysis_code,
        "policy_code": "POL-IT-INCIDENT",
        "policy_version": inc_pol.version if inc_pol else "missing",
        "auto_close_or_merge_allowed": False,
        "error_signatures": sorted(all_signatures),
        "correlated_services": correlated_svcs,
        "open_ticket_count": len(tickets),
        "confirmed_causes": confirmed_causes,
        "hypotheses": hypotheses,
        "uncorrelated_tickets": uncorrelated_tickets,
        "recommended_plan": recommended_plan,
    }
