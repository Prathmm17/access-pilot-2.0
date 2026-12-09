"""Sanitization, authorization scoping, and policy-revalidation guardrails for TrueForge Memory (Zep)."""

from __future__ import annotations

import re
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.employees import Employee
from app.models.governance import PolicyDocument

FORBIDDEN_MEMORY_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("password_or_credential", re.compile(r"\b(password|passwd|secret_key|private_key)\b\s*[:=]", re.IGNORECASE)),
    ("api_key_or_token", re.compile(r"(AIza[0-9A-Za-z_\-]{20,}|sk-[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9\-_.]{12,})", re.IGNORECASE)),
    ("confidential_payroll", re.compile(r"\b(salary|annual_pay|base_pay|bonus|ssn|bank_routing|iban)\b", re.IGNORECASE)),
    ("reusable_approval_auth", re.compile(r"\b(approval_proof_token|pre_approved|reusable_approval|bypass_hitl)\b", re.IGNORECASE)),
)


def sanitize_memory_candidate(
    db: Session,
    *,
    actor: Employee,
    memory_text: str,
    category: str,
    policy_code: str,
    scope: str = "user",
) -> dict[str, Any]:
    """Validate and sanitize a memory candidate before storing in TrueForge's configured memory provider.

    Blocks passwords, API keys, payroll figures, and reusable approval tokens.
    Binds memory scope strictly to authenticated user or Nexora org context and current policy version.
    """
    cleaned = memory_text.strip()
    if len(cleaned) < 5:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Memory candidate text too short.")

    for label, rx in FORBIDDEN_MEMORY_PATTERNS:
        if rx.search(cleaned):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Blocked unsafe memory content ({label}): secrets, payroll data, and approval tokens cannot be stored.",
            )

    if category not in {"verified_resolution_pattern", "incident_signature", "user_preference"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unsupported memory category '{category}'.")

    if scope not in {"user", "organization"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid memory scope '{scope}'.")

    if scope == "organization" and actor.role not in {"it_admin", "hr_admin", "manager"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators or managers may record organization-wide patterns.",
        )

    pol = db.scalar(
        select(PolicyDocument).where(
            PolicyDocument.policy_code == policy_code,
            PolicyDocument.is_active.is_(True),
        )
    )
    if pol is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot record resolution pattern without active policy '{policy_code}'.",
        )

    return {
        "sanitized_text": cleaned[:800],
        "category": category,
        "scope": scope,
        "tenant_namespace": "nexora-technologies" if scope == "organization" else f"nexora-technologies:user:{actor.id}",
        "actor_employee_code": actor.employee_code,
        "policy_code": pol.policy_code,
        "policy_version_at_capture": pol.version,
        "revalidation_required_on_recall": True,
        "contains_reusable_authorization": False,
    }


def validate_recalled_memory_context(
    db: Session,
    *,
    requester: Employee,
    memory_record: dict[str, Any],
) -> dict[str, Any]:
    """Enforce cross-user/org isolation and live policy revalidation when reusing a recalled pattern."""
    ns = str(memory_record.get("tenant_namespace", ""))
    scope = str(memory_record.get("scope", "user"))
    if scope == "user" and ns != f"nexora-technologies:user:{requester.id}":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cross-user memory access blocked: namespace does not match authenticated user.",
        )
    if scope == "organization" and not ns.startswith("nexora-technologies"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cross-organization memory access blocked.",
        )

    policy_code = str(memory_record.get("policy_code", ""))
    captured_ver = str(memory_record.get("policy_version_at_capture", ""))
    live_pol = db.scalar(
        select(PolicyDocument).where(
            PolicyDocument.policy_code == policy_code,
            PolicyDocument.is_active.is_(True),
        )
    )
    if live_pol is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Policy drift detected: '{policy_code}' is no longer active.",
        )

    return {
        "authorized": True,
        "revalidated_policy_code": live_pol.policy_code,
        "revalidated_policy_version": live_pol.version,
        "policy_version_changed": live_pol.version != captured_ver,
        "hitl_still_required": True,
    }
