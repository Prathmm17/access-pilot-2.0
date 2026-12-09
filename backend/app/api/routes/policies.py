from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.security import get_current_employee
from app.db.session import get_db
from app.models.employees import Employee
from app.models.governance import PolicyDocument
from app.models.systems import InternalDashboard, RepoWorkspace, SlackChannel
from app.schemas import (
    InternalDashboardOut,
    PolicyOut,
    RepoWorkspaceOut,
    SlackChannelOut,
)

router = APIRouter(prefix="/api/v1", tags=["policies-and-systems"])


@router.get("/policies", response_model=list[PolicyOut])
def list_policies(
    category: str | None = None,
    active_only: bool = True,
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[PolicyOut]:
    stmt = select(PolicyDocument).order_by(
        PolicyDocument.policy_code, PolicyDocument.version.desc()
    )
    if category:
        stmt = stmt.where(PolicyDocument.category == category)
    if active_only:
        stmt = stmt.where(PolicyDocument.is_active.is_(True))
    return [PolicyOut.model_validate(p) for p in db.scalars(stmt).all()]


@router.get("/policies/{policy_code}", response_model=list[PolicyOut])
def get_policy_versions(
    policy_code: str,
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[PolicyOut]:
    rows = list(
        db.scalars(
            select(PolicyDocument)
            .where(PolicyDocument.policy_code == policy_code)
            .order_by(PolicyDocument.version.desc())
        ).all()
    )
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Policy code not found."
        )
    return [PolicyOut.model_validate(p) for p in rows]


@router.get("/systems/repos", response_model=list[RepoWorkspaceOut])
def list_repos(
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[RepoWorkspaceOut]:
    rows = db.scalars(select(RepoWorkspace).order_by(RepoWorkspace.slug)).all()
    return [RepoWorkspaceOut.model_validate(r) for r in rows]


@router.get("/systems/slack-channels", response_model=list[SlackChannelOut])
def list_slack_channels(
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[SlackChannelOut]:
    rows = db.scalars(select(SlackChannel).order_by(SlackChannel.channel_name)).all()
    return [SlackChannelOut.model_validate(c) for c in rows]


@router.get("/systems/dashboards", response_model=list[InternalDashboardOut])
def list_dashboards(
    _current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[InternalDashboardOut]:
    rows = db.scalars(
        select(InternalDashboard).order_by(InternalDashboard.slug)
    ).all()
    return [InternalDashboardOut.model_validate(d) for d in rows]
