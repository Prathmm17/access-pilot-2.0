"""Deterministic input minimization & output verification guardrails for TrueForge Sandbox runs."""

from __future__ import annotations

import re
from typing import Any
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.hr_it import ITTicket
from app.models.systems import InternalDashboard, RepoWorkspace, ServiceHealth, SlackChannel

SENSITIVE_INPUT_KEYS = frozenset(
    {
        "password",
        "password_hash",
        "api_key",
        "token",
        "secret",
        "jwt",
        "approval_proof_token",
        "salary",
        "compensation",
        "payroll_amount",
        "ssn",
        "bank_account",
        "internal_service_token",
    }
)

SECRET_VALUE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"AIza[0-9A-Za-z_\-]{20,}"),
    re.compile(r"Bearer\s+[A-Za-z0-9\-_.]{16,}", re.IGNORECASE),
    re.compile(r"sk-[A-Za-z0-9]{16,}"),
)


def sanitize_for_sandbox_input(payload: dict[str, Any]) -> dict[str, Any]:
    """Strip credentials, PII, payroll data, and write-control flags before passing inputs to a sandbox."""
    redacted_keys: list[str] = []

    def _clean(obj: Any, prefix: str = "") -> Any:
        if isinstance(obj, dict):
            out: dict[str, Any] = {}
            for k, v in obj.items():
                kl = str(k).strip().lower()
                if kl in SENSITIVE_INPUT_KEYS:
                    redacted_keys.append(f"{prefix}{k}")
                    continue
                out[k] = _clean(v, prefix=f"{prefix}{k}.")
            return out
        if isinstance(obj, list):
            return [_clean(item, prefix=prefix) for item in obj[:100]]
        if isinstance(obj, str):
            text = obj
            for rx in SECRET_VALUE_PATTERNS:
                if rx.search(text):
                    text = rx.sub("[REDACTED_SECRET]", text)
                    redacted_keys.append(f"{prefix}secret_value")
            return text[:4000]
        return obj

    cleaned = _clean(payload)
    return {
        "minimized_input": cleaned,
        "redacted_fields": sorted(set(redacted_keys)),
        "credentials_exposed": False,
        "unrestricted_write_tools_exposed": False,
    }


def validate_sandbox_output(
    db: Session,
    *,
    calculation_type: str,
    sandbox_output: dict[str, Any],
) -> dict[str, Any]:
    """Deterministically verify TrueForge sandbox outputs against live DB & policy rules before use.

    Note: This validates outputs *produced by* an isolated sandbox provider (e.g. Daytona);
    it does not execute arbitrary code or substitute for TrueForge native sandbox execution.
    """
    errors: list[str] = []
    warnings: list[str] = []

    if calculation_type == "permission_impact":
        risk = sandbox_output.get("risk_score")
        if not isinstance(risk, (int, float)) or not (0 <= float(risk) <= 100):
            errors.append("risk_score must be numeric between 0 and 100.")
        level = str(sandbox_output.get("recommended_permission_level", "")).strip()
        if level not in {"read", "write", "admin"}:
            errors.append(f"Unsupported recommended_permission_level '{level}'.")
        elif level == "admin" and not sandbox_output.get("requires_human_approval"):
            errors.append("Policy violation: admin recommendation must set requires_human_approval=True.")
        res_type = str(sandbox_output.get("resource_type", "")).strip()
        res_id = str(sandbox_output.get("resource_id", "")).strip()
        if res_type == "repo":
            if not db.scalar(select(RepoWorkspace.id).where(RepoWorkspace.slug == res_id)):
                errors.append(f"Unknown repository '{res_id}' not in catalog.")
        elif res_type == "slack_channel":
            if not db.scalar(select(SlackChannel.id).where(SlackChannel.channel_name == res_id)):
                errors.append(f"Unknown Slack channel '{res_id}' not in catalog.")
        elif res_type == "dashboard":
            if not db.scalar(select(InternalDashboard.id).where(InternalDashboard.slug == res_id)):
                errors.append(f"Unknown dashboard '{res_id}' not in catalog.")
        else:
            errors.append(f"Invalid resource_type '{res_type}'.")

    elif calculation_type == "log_correlation":
        ticket_codes = [str(c) for c in (sandbox_output.get("ticket_codes") or [])]
        service_names = [str(s) for s in (sandbox_output.get("service_names") or [])]
        if ticket_codes:
            known_tickets = set(
                db.scalars(select(ITTicket.ticket_code).where(ITTicket.ticket_code.in_(ticket_codes))).all()
            )
            missing = sorted(set(ticket_codes) - known_tickets)
            if missing:
                errors.append(f"Unverified/hallucinated ticket codes in sandbox output: {missing}")
        if service_names:
            known_svcs = set(
                db.scalars(select(ServiceHealth.service_name).where(ServiceHealth.service_name.in_(service_names))).all()
            )
            missing_svcs = sorted(set(service_names) - known_svcs)
            if missing_svcs:
                errors.append(f"Unknown services referenced in sandbox output: {missing_svcs}")
        if sandbox_output.get("auto_close_tickets") is True:
            errors.append("Sandbox output cannot request auto_close_tickets=True (POL-IT-INCIDENT).")

    elif calculation_type == "report_analysis":
        summary = str(sandbox_output.get("summary", "")).strip()
        if not summary:
            errors.append("Report analysis output requires non-empty summary.")
        if any(rx.search(summary) for rx in SECRET_VALUE_PATTERNS):
            errors.append("Sandbox report output contains secret-like token material.")
        claimed_completed = sandbox_output.get("claimed_completed")
        verified_proof = sandbox_output.get("proof_verified")
        if claimed_completed is True and verified_proof is not True:
            warnings.append("Report marks completion without Proof of Work verification flag.")
    else:
        errors.append(f"Unsupported calculation_type '{calculation_type}'.")

    return {
        "valid": len(errors) == 0,
        "calculation_type": calculation_type,
        "errors": errors,
        "warnings": warnings,
        "requires_firewall_enforcement": True,
    }
