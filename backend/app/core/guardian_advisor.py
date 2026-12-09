"""Module 2 — AI Guardian: advisory plan/policy/simulation review layer (never bypasses Policy Firewall)."""

from __future__ import annotations

import json
import uuid
from typing import Any
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.shadow_engine import simulate_action
from app.models.employees import Employee
from app.models.governance import PolicyDocument
from app.models.intelligence import GuardianReview

REQUIRED_ARGUMENTS_BY_ACTION: dict[str, tuple[str, ...]] = {
    "permission_grant": ("resource_type", "resource_id", "permission_level", "justification"),
    "leave_request": ("leave_type", "start_date", "end_date", "reason"),
    "onboarding_provision": ("target_employee_identifier",),
    "service_health_update": ("service_name", "status", "latency_ms", "expected_version"),
}


def find_missing_information(action_type: str, arguments: dict[str, Any]) -> list[str]:
    """Identify essential missing or underspecified plan parameters."""
    missing: list[str] = []
    for key in REQUIRED_ARGUMENTS_BY_ACTION.get(action_type, ()):
        if key == "target_employee_identifier":
            val = arguments.get("target_employee_identifier") or arguments.get("target_employee_id")
        else:
            val = arguments.get(key)
        if val is None or (isinstance(val, str) and not val.strip()):
            missing.append(key)
    if action_type == "permission_grant" and arguments.get("is_temporary") is True:
        if not arguments.get("duration_hours"):
            missing.append("duration_hours")
    return missing


def evaluate_with_guardian(
    db: Session,
    *,
    actor: Employee,
    action_type: str,
    arguments: dict[str, Any],
    trueforge_session_id: str | None = None,
    specialist_output: dict[str, Any] | None = None,
    trueforge_agent_name: str = "accesspilot-guardian-agent",
    persist: bool = True,
) -> dict[str, Any]:
    """Produce a structured advisory review grounded in Shadow Execution and active policy.

    Note: The Guardian is strictly an advisory intelligence layer (`advisory_only=True`).
    Deterministic RBAC, Policy Firewall rules, and HITL approvals remain mandatory.
    """
    missing_info = find_missing_information(action_type, arguments)
    sim = simulate_action(db, actor=actor, action_type=action_type, arguments=arguments, persist=persist)

    pol = db.scalar(
        select(PolicyDocument).where(
            PolicyDocument.policy_code == sim["policy_code"],
            PolicyDocument.is_active.is_(True),
        )
    )
    citations = [
        {
            "policy_code": sim["policy_code"],
            "version": pol.version if pol else sim["policy_version"],
            "summary": pol.summary if pol else "Policy document missing or inactive.",
        }
    ]

    reasons: list[str] = []
    confidence = 0.92
    if missing_info:
        recommendation = "clarify"
        confidence = 0.95
        reasons.append(f"Missing required parameters before evaluation: {', '.join(missing_info)}.")
    elif sim["policy_violations"]:
        if sim["safer_alternatives"]:
            recommendation = "approve_with_modifications"
            confidence = 0.9
            reasons.extend([v["reason"] for v in sim["policy_violations"]])
            reasons.append("Safer least-privilege alternative available.")
        else:
            recommendation = "deny"
            confidence = 0.97
            reasons.extend([v["reason"] for v in sim["policy_violations"]])
    elif sim["safer_alternatives"] and sim["privilege_escalation_risk"] in {"high", "critical"}:
        recommendation = "approve_with_modifications"
        confidence = 0.88
        reasons.extend(sim["risk_factors"])
        reasons.append("High privilege level; narrower scoped temporary alternative recommended.")
    else:
        recommendation = "approve"
        reasons.append("Shadow simulation shows zero policy violations and bounded scope.")
        if sim["risk_factors"]:
            reasons.extend(sim["risk_factors"])
        reasons.append("Mandatory HITL human approval and Policy Firewall validation still apply.")

    if isinstance(specialist_output, dict):
        if isinstance(specialist_output.get("reasons"), list):
            for item in specialist_output["reasons"][:4]:
                if isinstance(item, str) and item.strip() and item not in reasons:
                    reasons.append(item.strip())
        sp_rec = specialist_output.get("recommendation")
        if (
            isinstance(sp_rec, str)
            and sp_rec in {"approve", "approve_with_modifications", "clarify", "deny"}
            and not sim["policy_violations"]
            and not missing_info
        ):
            recommendation = sp_rec

    review_code = f"GRD-{uuid.uuid4().hex[:8].upper()}"
    if persist:
        db.add(
            GuardianReview(
                review_code=review_code,
                trueforge_session_id=trueforge_session_id,
                trueforge_agent_name=trueforge_agent_name,
                simulation_id=sim["simulation_id"],
                requester_id=actor.id,
                recommendation=recommendation,
                confidence=confidence,
                reasons_json=json.dumps(reasons, default=str),
                policy_citations_json=json.dumps(citations, default=str),
                suggested_modifications_json=json.dumps(sim["safer_alternatives"], default=str),
                missing_information_json=json.dumps(missing_info, default=str),
                advisory_only=True,
            )
        )
        db.flush()

    return {
        "review_code": review_code,
        "advisory_only": True,
        "deterministic_firewall_required": True,
        "trueforge_session_id": trueforge_session_id,
        "trueforge_agent_name": trueforge_agent_name,
        "simulation_id": sim["simulation_id"],
        "plan_hash": sim["plan_hash"],
        "recommendation": recommendation,
        "confidence": confidence,
        "reasons": reasons,
        "policy_citations": citations,
        "suggested_modifications": sim["safer_alternatives"],
        "missing_information": missing_info,
        "simulation": sim,
    }
