"""Module 1 — Shadow Execution Engine: deterministic read-only action and permission simulator."""

from __future__ import annotations

from datetime import date
import hashlib
import json
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.employees import Department, Employee, OnboardingRecord
from app.models.governance import PermissionGrant, PolicyDocument
from app.models.hr_it import LeaveBalance
from app.models.intelligence import ShadowSimulation
from app.models.systems import (
    InternalDashboard,
    RepoWorkspace,
    ServiceHealth,
    SlackChannel,
)

DEPARTMENT_BASELINES: dict[str, list[dict[str, str]]] = {
    "ENG": [
        {"resource_type": "repo", "resource_id": "nexora/core-api", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#eng-platform", "permission_level": "write"},
    ],
    "PLAT": [
        {"resource_type": "repo", "resource_id": "nexora/infra-terraform", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#it-helpdesk", "permission_level": "write"},
    ],
    "SEC": [
        {"resource_type": "repo", "resource_id": "nexora/sec-policies", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#sec-incidents", "permission_level": "read"},
    ],
    "HR": [
        {"resource_type": "repo", "resource_id": "nexora/hr-analytics", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#hr-people-ops", "permission_level": "write"},
    ],
    "FIN": [
        {"resource_type": "slack_channel", "resource_id": "#all-nexora", "permission_level": "write"},
    ],
    "PROD": [
        {"resource_type": "repo", "resource_id": "nexora/web-portal", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#all-nexora", "permission_level": "write"},
    ],
    "CS": [
        {"resource_type": "slack_channel", "resource_id": "#it-helpdesk", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#all-nexora", "permission_level": "write"},
    ],
}

SUPPORTED_SIMULATION_ACTIONS = frozenset(
    {
        "permission_grant",
        "leave_request",
        "onboarding_provision",
        "service_health_update",
    }
)


def _canonical_hash(payload: dict[str, Any]) -> str:
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _active_policy_map(db: Session) -> dict[str, PolicyDocument]:
    docs = list(db.scalars(select(PolicyDocument).where(PolicyDocument.is_active.is_(True))).all())
    return {d.policy_code: d for d in docs}


def _simulate_permission_grant(
    db: Session,
    *,
    actor: Employee,
    arguments: dict[str, Any],
    policies: dict[str, PolicyDocument],
) -> dict[str, Any]:
    resource_type = str(arguments.get("resource_type", "")).strip()
    resource_id = str(arguments.get("resource_id", "")).strip()
    permission_level = str(arguments.get("permission_level", "read")).strip() or "read"
    is_temporary = bool(arguments.get("is_temporary", False))
    duration_hours = arguments.get("duration_hours")

    current_grants = list(
        db.scalars(
            select(PermissionGrant).where(
                PermissionGrant.employee_id == actor.id,
                PermissionGrant.status.in_(["active", "pending_approval"]),
            )
        ).all()
    )
    before_access = [
        {
            "grant_id": g.id,
            "resource_type": g.resource_type,
            "resource_id": g.resource_id,
            "permission_level": g.permission_level,
            "is_temporary": g.is_temporary,
            "status": g.status,
        }
        for g in current_grants
    ]

    violations: list[dict[str, str]] = []
    safer_alternatives: list[dict[str, Any]] = []
    risk_factors: list[str] = []
    risk_score = 10

    pol = policies.get("POL-IT-ACCESS")
    if pol is None:
        violations.append({"policy_code": "POL-IT-ACCESS", "reason": "No active POL-IT-ACCESS policy found."})
        risk_score += 20

    if actor.status != "active":
        violations.append(
            {
                "policy_code": "POL-IT-ACCESS",
                "reason": f"Employee status '{actor.status}' is not eligible for active access grants.",
            }
        )
        risk_score += 45

    if permission_level == "admin" and not is_temporary and actor.role != "it_admin":
        violations.append(
            {
                "policy_code": "POL-IT-ACCESS",
                "reason": "Least-privilege policy prohibits permanent admin access for non-it_admin roles.",
            }
        )
        risk_score += 65
        safer_alternatives.append(
            {
                "permission_level": "read" if resource_type == "dashboard" else "write",
                "is_temporary": True,
                "duration_hours": 12,
                "rationale": "Replace permanent admin privilege with time-bounded scoped access.",
            }
        )
    elif permission_level == "admin":
        risk_score += 40
        risk_factors.append("Administrative privilege level requested.")
        safer_alternatives.append(
            {
                "permission_level": "write",
                "is_temporary": True,
                "duration_hours": min(int(duration_hours or 24), 24),
                "rationale": "Downgrade from admin to temporary write access unless root config changes are required.",
            }
        )
    elif permission_level == "write":
        risk_score += 20
        risk_factors.append("Write mutation capability on shared enterprise resource.")
        if not is_temporary:
            safer_alternatives.append(
                {
                    "permission_level": "write",
                    "is_temporary": True,
                    "duration_hours": 24,
                    "rationale": "Bind write access to a 24-hour expiration window.",
                }
            )

    if not is_temporary:
        risk_score += 15
        risk_factors.append("Standing (non-expiring) permission increases long-term exposure.")

    catalog_sensitivity = "standard"
    catalog_exists = True
    if resource_type == "repo":
        repo = db.scalar(select(RepoWorkspace).where(RepoWorkspace.slug == resource_id))
        if repo is None:
            catalog_exists = False
        elif repo.visibility == "private":
            catalog_sensitivity = "private"
            risk_score += 10
            risk_factors.append(f"Target repository '{resource_id}' is private.")
    elif resource_type == "slack_channel":
        ch = db.scalar(select(SlackChannel).where(SlackChannel.channel_name == resource_id))
        if ch is None:
            catalog_exists = False
        elif ch.is_private:
            catalog_sensitivity = "private"
            risk_score += 10
            risk_factors.append(f"Target channel '{resource_id}' is private.")
    elif resource_type == "dashboard":
        dash = db.scalar(select(InternalDashboard).where(InternalDashboard.slug == resource_id))
        if dash is None:
            catalog_exists = False
        else:
            catalog_sensitivity = dash.sensitivity
            if dash.sensitivity in {"restricted", "confidential"}:
                risk_score += 15
                risk_factors.append(f"Target dashboard '{resource_id}' sensitivity is '{dash.sensitivity}'.")

    if not catalog_exists:
        violations.append(
            {
                "policy_code": "POL-IT-ACCESS",
                "reason": f"Target {resource_type} '{resource_id}' does not exist in Nexora catalog.",
            }
        )
        risk_score += 20

    already_active = [
        g for g in before_access if g["resource_type"] == resource_type and g["resource_id"] == resource_id and g["status"] == "active"
    ]
    if already_active:
        risk_factors.append("Target resource already has an active grant for this employee.")

    projected_grant = {
        "resource_type": resource_type,
        "resource_id": resource_id,
        "permission_level": permission_level,
        "is_temporary": is_temporary,
        "duration_hours": duration_hours,
        "status": "blocked" if violations else "active (after IT Admin HITL)",
        "sensitivity": catalog_sensitivity,
    }
    after_access = [*before_access, projected_grant] if not already_active else before_access

    affected_resources = [
        {
            "resource_type": resource_type or "unknown",
            "resource_id": resource_id or "missing",
            "action": "grant" if not already_active else "no_op_existing",
            "current_state": "active" if already_active else "none",
            "projected_state": "blocked" if violations else f"{permission_level} ({'temporary' if is_temporary else 'standing'})",
        }
    ]
    return {
        "policy_code": "POL-IT-ACCESS",
        "policy_version": pol.version if pol else "missing",
        "target_resource": f"{resource_type}:{resource_id}",
        "before_access": {"active_or_pending_grants": before_access, "count": len(before_access)},
        "after_access": {"projected_grants": after_access, "count": len(after_access)},
        "affected_resources": affected_resources,
        "risk_score": min(100, risk_score),
        "risk_factors": risk_factors,
        "policy_violations": violations,
        "safer_alternatives": safer_alternatives,
    }


def _simulate_leave_request(
    db: Session,
    *,
    actor: Employee,
    arguments: dict[str, Any],
    policies: dict[str, PolicyDocument],
) -> dict[str, Any]:
    leave_type = str(arguments.get("leave_type", "annual")).strip()
    start_s = str(arguments.get("start_date", "")).strip()
    end_s = str(arguments.get("end_date", "")).strip()
    violations: list[dict[str, str]] = []
    safer_alternatives: list[dict[str, Any]] = []
    risk_factors: list[str] = []
    risk_score = 10

    pol = policies.get("POL-HR-LEAVE")
    days_requested = 0.0
    year = 2026
    if start_s and end_s:
        try:
            sd = date.fromisoformat(start_s)
            ed = date.fromisoformat(end_s)
            year = sd.year
            if ed < sd:
                violations.append({"policy_code": "POL-HR-LEAVE", "reason": "end_date precedes start_date."})
                risk_score += 25
            else:
                days_requested = float((ed - sd).days + 1)
        except ValueError:
            violations.append({"policy_code": "POL-HR-LEAVE", "reason": "Dates must be ISO YYYY-MM-DD."})
            risk_score += 20
    else:
        violations.append({"policy_code": "POL-HR-LEAVE", "reason": "start_date and end_date are required."})
        risk_score += 20

    if actor.status != "active":
        violations.append({"policy_code": "POL-HR-LEAVE", "reason": f"Employee status '{actor.status}' cannot submit leave."})
        risk_score += 35

    bal = db.scalar(
        select(LeaveBalance).where(
            LeaveBalance.employee_id == actor.id,
            LeaveBalance.leave_type == leave_type,
            LeaveBalance.year == year,
        )
    )
    rem_before = bal.remaining_days if bal else 0.0
    used_before = bal.used_days if bal else 0.0
    if bal is None:
        violations.append({"policy_code": "POL-HR-LEAVE", "reason": f"No {leave_type} balance found for {year}."})
        risk_score += 25
    elif days_requested > rem_before:
        violations.append(
            {
                "policy_code": "POL-HR-LEAVE",
                "reason": f"Insufficient {leave_type} balance: requested {days_requested}, remaining {rem_before}.",
            }
        )
        risk_score += 35
        if rem_before >= 1.0:
            safer_alternatives.append(
                {
                    "leave_type": leave_type,
                    "max_days_available": rem_before,
                    "rationale": f"Reduce leave duration to <= {rem_before} days to fit accrued balance.",
                }
            )

    if days_requested > 5:
        risk_factors.append("Extended leave duration (> 5 days) requires manager capacity review.")
        risk_score += 10

    rem_after = max(0.0, rem_before - days_requested) if not violations else rem_before
    used_after = (used_before + days_requested) if not violations else used_before
    return {
        "policy_code": "POL-HR-LEAVE",
        "policy_version": pol.version if pol else "missing",
        "target_resource": f"leave_balance:{actor.employee_code}:{leave_type}:{year}",
        "before_access": {"remaining_days": rem_before, "used_days": used_before, "leave_type": leave_type},
        "after_access": {"remaining_days": rem_after, "used_days": used_after, "projected_status": "blocked" if violations else "approved (after Manager HITL)"},
        "affected_resources": [
            {
                "resource_type": "leave_balance",
                "resource_id": f"{actor.employee_code}:{leave_type}:{year}",
                "action": "deduct_balance" if not violations else "blocked",
                "current_state": f"remaining={rem_before}",
                "projected_state": f"remaining={rem_after}",
            }
        ],
        "risk_score": min(100, risk_score),
        "risk_factors": risk_factors,
        "policy_violations": violations,
        "safer_alternatives": safer_alternatives,
    }


def _simulate_onboarding_provision(
    db: Session,
    *,
    actor: Employee,
    arguments: dict[str, Any],
    policies: dict[str, PolicyDocument],
) -> dict[str, Any]:
    ident = str(
        arguments.get("target_employee_identifier")
        or arguments.get("target_employee_id")
        or actor.id
    ).strip()
    target = db.get(Employee, ident) or db.scalar(select(Employee).where(Employee.employee_code == ident))
    pol = policies.get("POL-SEC-ONBOARD")
    violations: list[dict[str, str]] = []
    risk_factors: list[str] = []
    safer_alternatives: list[dict[str, Any]] = []
    risk_score = 15

    if actor.role not in {"hr_admin", "it_admin"}:
        violations.append({"policy_code": "POL-SEC-ONBOARD", "reason": f"Role '{actor.role}' cannot provision onboarding."})
        risk_score += 50
        if target is None or target.id != actor.id:
            return {
                "policy_code": "POL-SEC-ONBOARD",
                "policy_version": pol.version if pol else "missing",
                "target_resource": f"onboarding_record:{ident}",
                "before_access": {},
                "after_access": {},
                "affected_resources": [],
                "risk_score": min(100, risk_score),
                "risk_factors": risk_factors,
                "policy_violations": violations,
                "safer_alternatives": safer_alternatives,
            }
    if target is None:
        violations.append({"policy_code": "POL-SEC-ONBOARD", "reason": f"Target employee '{ident}' not found."})
        return {
            "policy_code": "POL-SEC-ONBOARD",
            "policy_version": pol.version if pol else "missing",
            "target_resource": f"onboarding_record:{ident}",
            "before_access": {},
            "after_access": {},
            "affected_resources": [],
            "risk_score": 60,
            "risk_factors": risk_factors,
            "policy_violations": violations,
            "safer_alternatives": safer_alternatives,
        }

    if target.status == "offboarding":
        violations.append({"policy_code": "POL-SEC-ONBOARD", "reason": f"Target '{target.employee_code}' is offboarding."})
        risk_score += 50

    rec = db.scalar(select(OnboardingRecord).where(OnboardingRecord.employee_id == target.id))
    dept = db.get(Department, target.department_id)
    dept_code = dept.code if dept else "ENG"
    baseline = DEPARTMENT_BASELINES.get(dept_code, [])
    if rec and rec.status == "completed":
        violations.append({"policy_code": "POL-SEC-ONBOARD", "reason": f"Onboarding for {target.employee_code} is already completed."})
        risk_score += 20

    before_state = (
        {
            "onboarding_status": rec.status,
            "laptop_provisioned": rec.laptop_provisioned,
            "accounts_provisioned": rec.accounts_provisioned,
            "policy_acknowledged": rec.policy_acknowledged,
            "department": dept_code,
        }
        if rec
        else {"onboarding_status": "missing"}
    )
    after_state = {
        **before_state,
        "laptop_provisioned": True if not violations else before_state.get("laptop_provisioned"),
        "accounts_provisioned": True if not violations else before_state.get("accounts_provisioned"),
        "department_grants": [b["resource_id"] for b in baseline] if not violations else [],
        "projected_status": "blocked" if violations else ("completed" if (rec and rec.policy_acknowledged) else "in_progress"),
    }
    if rec and not rec.policy_acknowledged:
        risk_factors.append("New hire has not acknowledged POL-SEC-ONBOARD; workflow will stay partially_completed.")
        risk_score += 10

    affected = [
        {
            "resource_type": b["resource_type"],
            "resource_id": b["resource_id"],
            "action": "grant_baseline" if not violations else "blocked",
            "current_state": "unprovisioned",
            "projected_state": b["permission_level"] if not violations else "blocked",
        }
        for b in baseline
    ]
    return {
        "policy_code": "POL-SEC-ONBOARD",
        "policy_version": pol.version if pol else "missing",
        "target_resource": f"onboarding_record:{target.employee_code}",
        "before_access": before_state,
        "after_access": after_state,
        "affected_resources": affected,
        "risk_score": min(100, risk_score),
        "risk_factors": risk_factors,
        "policy_violations": violations,
        "safer_alternatives": safer_alternatives,
    }


def _simulate_service_health_update(
    db: Session,
    *,
    actor: Employee,
    arguments: dict[str, Any],
    policies: dict[str, PolicyDocument],
) -> dict[str, Any]:
    svc_name = str(arguments.get("service_name", "")).strip()
    target_status = str(arguments.get("status", "healthy")).strip()
    svc = db.scalar(select(ServiceHealth).where(ServiceHealth.service_name == svc_name)) if svc_name else None
    pol = policies.get("POL-IT-INCIDENT")
    violations: list[dict[str, str]] = []
    risk_score = 15
    if actor.role != "it_admin":
        violations.append({"policy_code": "POL-IT-INCIDENT", "reason": "Only it_admin may update production service health."})
        risk_score += 55
    if svc is None:
        violations.append({"policy_code": "POL-IT-INCIDENT", "reason": f"Service '{svc_name}' not found."})
        risk_score += 30
    before = {"status": svc.status, "latency_ms": svc.latency_ms} if svc else {}
    after = {"status": target_status, "latency_ms": arguments.get("latency_ms")} if svc and not violations else before
    return {
        "policy_code": "POL-IT-INCIDENT",
        "policy_version": pol.version if pol else "missing",
        "target_resource": f"service_health:{svc_name}",
        "before_access": before,
        "after_access": after,
        "affected_resources": [
            {
                "resource_type": "service_health",
                "resource_id": svc_name,
                "action": "update_health" if not violations else "blocked",
                "current_state": str(before),
                "projected_state": str(after),
            }
        ],
        "risk_score": min(100, risk_score),
        "risk_factors": ["Production service health change triggers incident reconciliation."],
        "policy_violations": violations,
        "safer_alternatives": [],
    }


def _risk_level(score: int) -> str:
    if score >= 75:
        return "critical"
    if score >= 50:
        return "high"
    if score >= 25:
        return "medium"
    if score > 0:
        return "low"
    return "none"


def simulate_action(
    db: Session,
    *,
    actor: Employee,
    action_type: str,
    arguments: dict[str, Any],
    persist: bool = False,
) -> dict[str, Any]:
    """Run a pure read-only deterministic simulation of a proposed helpdesk action.

    Guarantees zero mutations to live Nexora domain state.
    """
    if action_type not in SUPPORTED_SIMULATION_ACTIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported simulation action_type '{action_type}'.",
        )

    policies = _active_policy_map(db)
    if action_type == "permission_grant":
        core = _simulate_permission_grant(db, actor=actor, arguments=arguments, policies=policies)
    elif action_type == "leave_request":
        core = _simulate_leave_request(db, actor=actor, arguments=arguments, policies=policies)
    elif action_type == "onboarding_provision":
        core = _simulate_onboarding_provision(db, actor=actor, arguments=arguments, policies=policies)
    else:
        core = _simulate_service_health_update(db, actor=actor, arguments=arguments, policies=policies)

    plan_hash = _canonical_hash(
        {
            "actor_id": actor.id,
            "actor_role": actor.role,
            "action_type": action_type,
            "policy_code": core["policy_code"],
            "policy_version": core["policy_version"],
            "arguments": arguments,
            "before_access": core["before_access"],
        }
    )
    sim_id = f"SIM-{plan_hash[:12].upper()}"
    level = _risk_level(core["risk_score"])

    result = {
        "simulation_id": sim_id,
        "plan_hash": plan_hash,
        "read_only": True,
        "mutated_live_state": False,
        "actor_employee_code": actor.employee_code,
        "action_type": action_type,
        "target_resource": core["target_resource"],
        "policy_code": core["policy_code"],
        "policy_version": core["policy_version"],
        "privilege_escalation_risk": level,
        "risk_score": core["risk_score"],
        "risk_factors": core["risk_factors"],
        "before_access": core["before_access"],
        "after_access": core["after_access"],
        "affected_resources": core["affected_resources"],
        "policy_violations": core["policy_violations"],
        "safer_alternatives": core["safer_alternatives"],
        "eligible_if_approved": len(core["policy_violations"]) == 0,
    }

    if persist:
        existing = db.scalar(
            select(ShadowSimulation).where(ShadowSimulation.simulation_id == sim_id)
        )
        if existing is None:
            try:
                with db.begin_nested():
                    db.add(
                        ShadowSimulation(
                            simulation_id=sim_id,
                            plan_hash=plan_hash,
                            actor_id=actor.id,
                            action_type=action_type,
                            target_resource=core["target_resource"],
                            risk_level=level,
                            risk_score=core["risk_score"],
                            before_state_json=json.dumps(core["before_access"], default=str),
                            after_state_json=json.dumps(core["after_access"], default=str),
                            affected_resources_json=json.dumps(core["affected_resources"], default=str),
                            policy_violations_json=json.dumps(core["policy_violations"], default=str),
                            safer_alternatives_json=json.dumps(core["safer_alternatives"], default=str),
                        )
                    )
                    db.flush()
            except IntegrityError:
                # Concurrent deterministic simulation with identical simulation_id already persisted.
                pass

    return result
