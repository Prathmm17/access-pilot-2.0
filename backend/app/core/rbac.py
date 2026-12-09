from collections.abc import Callable
from fastapi import Depends, HTTPException, status
from app.core.security import get_current_employee
from app.models.employees import Employee

ALL_ROLES = frozenset({"employee", "manager", "hr_admin", "it_admin", "auditor"})
APPROVER_ROLES = frozenset({"manager", "hr_admin", "it_admin"})
AUDIT_READ_ROLES = frozenset({"auditor", "it_admin", "hr_admin"})


def require_roles(*allowed_roles: str) -> Callable[[Employee], Employee]:
    """Backend-enforced RBAC dependency; fails closed with HTTP 403."""
    allowed = frozenset(allowed_roles)

    def _dependency(current_user: Employee = Depends(get_current_employee)) -> Employee:
        if current_user.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{current_user.role}' is not permitted for this operation.",
            )
        return current_user

    return _dependency


def assert_can_view_employee_sensitive(actor: Employee, target: Employee) -> None:
    """Enforce least-privilege visibility for sensitive employee records."""
    if actor.id == target.id:
        return
    if actor.role in {"hr_admin", "it_admin", "auditor"}:
        return
    if actor.role == "manager" and target.manager_id == actor.id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Insufficient permissions to access this employee's private details.",
    )


def assert_can_decide_approval(
    *,
    actor: Employee,
    requester: Employee,
    required_role: str,
) -> None:
    """Enforce approver role, reporting scope, and block self-approval."""
    if actor.id == requester.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-approval is prohibited.",
        )
    if required_role == "manager":
        if actor.role == "hr_admin":
            return
        if actor.role == "manager" and requester.manager_id == actor.id:
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Only the requester's direct manager or hr_admin can decide "
                "manager-level approvals."
            ),
        )
    if actor.role != required_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{actor.role}' cannot decide approvals requiring '{required_role}'.",
        )
