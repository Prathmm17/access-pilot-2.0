"""Deterministic synthetic seed data for Nexora Technologies (local dev/test only)."""

from datetime import date, datetime, timedelta, timezone
import json
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.db.session import get_session_factory
from app.models.employees import (
    Department,
    Employee,
    OnboardingRecord,
    Project,
    ProjectAssignment,
)
from app.models.governance import (
    ApprovalRequest,
    AuditEvent,
    PermissionGrant,
    PolicyDocument,
    RoleDefinition,
)
from app.models.hr_it import ITTicket, LeaveBalance, LeaveRequest, TicketHistory
from app.models.systems import (
    IncidentLog,
    InternalDashboard,
    RepoWorkspace,
    ServiceHealth,
    SlackChannel,
)
from app.models.workflows import (
    ActionReceipt,
    AgentSessionRecord,
    ExecutionPlan,
    WorkflowState,
)

DEMO_ACCOUNTS = [
    {
        "employee_code": "NXR-0002",
        "email": "manager.demo@nexora.example",
        "full_name": "Aarav Deshmukh",
        "role": "manager",
        "title": "Engineering Manager",
        "dept_code": "ENG",
        "password": "NexoraDemo!Mgr2026",
        "location": "Bengaluru",
    },
    {
        "employee_code": "NXR-0008",
        "email": "hr.admin@nexora.example",
        "full_name": "Meera Krishnan",
        "role": "hr_admin",
        "title": "Senior HR Operations Lead",
        "dept_code": "HR",
        "password": "NexoraDemo!Hr2026",
        "location": "Hyderabad",
    },
    {
        "employee_code": "NXR-0012",
        "email": "it.admin@nexora.example",
        "full_name": "Rohan Kulkarni",
        "role": "it_admin",
        "title": "Lead IT Systems Administrator",
        "dept_code": "PLAT",
        "password": "NexoraDemo!It2026",
        "location": "Bengaluru",
    },
    {
        "employee_code": "NXR-0016",
        "email": "auditor.demo@nexora.example",
        "full_name": "Neha Chatterjee",
        "role": "auditor",
        "title": "Internal Compliance Auditor",
        "dept_code": "SEC",
        "password": "NexoraDemo!Aud2026",
        "location": "Pune",
    },
    {
        "employee_code": "NXR-0020",
        "email": "employee.demo@nexora.example",
        "full_name": "Kabir Verma",
        "role": "employee",
        "title": "Software Engineer II",
        "dept_code": "ENG",
        "password": "NexoraDemo!Emp2026",
        "location": "Bengaluru",
        "manager_code": "NXR-0002",
    },
]


def seed_nexora_data(
    db: Session,
    *,
    settings: Settings | None = None,
) -> dict[str, int]:
    """Populate 100 synthetic Nexora Technologies employees and enterprise systems."""
    cfg = settings or get_settings()
    if not cfg.is_local_dev_or_test:
        raise RuntimeError(
            "Refusing to run synthetic seed outside development/test APP_ENV."
        )

    existing_count = db.scalar(select(func.count()).select_from(Employee)) or 0
    if existing_count > 0:
        return {"already_seeded": 1, "employees": existing_count}

    now = datetime.now(timezone.utc)
    today = date(2026, 12, 6)

    # 1. Roles
    roles_data = [
        ("employee", "Employee", "Standard Nexora employee self-service role.", ["tickets:own", "leave:own", "policies:read"]),
        ("manager", "Manager", "People manager with direct-report leave/approval visibility.", ["tickets:own", "leave:team", "approvals:team"]),
        ("hr_admin", "HR Administrator", "HR operations admin managing leave, onboarding, and HR tickets.", ["employees:read", "onboarding:write", "leave:all", "approvals:hr"]),
        ("it_admin", "IT Administrator", "IT admin managing access grants, tickets, and service health.", ["permissions:manage", "tickets:all", "services:write", "approvals:it"]),
        ("auditor", "Security Auditor", "Read-only compliance auditor across audit logs and grants.", ["audit:read", "permissions:read", "approvals:read"]),
    ]
    for code, display, desc, scopes in roles_data:
        db.add(
            RoleDefinition(
                role_code=code,
                display_name=display,
                description=desc,
                default_scopes_json=json.dumps(scopes),
            )
        )

    # 2. Departments (7 departments)
    dept_specs = [
        ("ENG", "Core Engineering", "CC-101", "NXR-0001"),
        ("PLAT", "Platform & IT Infrastructure", "CC-102", "NXR-0012"),
        ("SEC", "Information Security", "CC-103", "NXR-0016"),
        ("HR", "People & HR Operations", "CC-104", "NXR-0008"),
        ("FIN", "Finance & Procurement", "CC-105", "NXR-0005"),
        ("PROD", "Product & Design", "CC-106", "NXR-0006"),
        ("CS", "Customer Success", "CC-107", "NXR-0007"),
    ]
    depts: dict[str, Department] = {}
    for code, name, cc, head_code in dept_specs:
        d = Department(code=code, name=name, cost_center=cc, head_employee_code=head_code)
        db.add(d)
        depts[code] = d
    db.flush()

    # 3. 100 Employees across departments
    first_names = [
        "Ananya", "Vikram", "Priya", "Siddharth", "Divya", "Arjun", "Kavya", "Ritesh",
        "Sneha", "Nikhil", "Pooja", "Aditya", "Tanvi", "Karan", "Ishita", "Pranav",
        "Shreya", "Gaurav", "Nandini", "Harsh",
    ]
    last_names = [
        "Sharma", "Patel", "Nair", "Iyer", "Reddy", "Gupta", "Menon", "Joshi",
        "Rao", "Bhat", "Kulkarni", "Sen", "Das", "Kapoor", "Malhotra",
    ]
    locations = ["Bengaluru", "Hyderabad", "Pune", "Chennai", "Gurugram"]
    dept_codes = ["ENG", "PLAT", "SEC", "HR", "FIN", "PROD", "CS"]
    bulk_hash = hash_password("NexoraSynth!User2026")
    demo_by_code = {d["employee_code"]: d for d in DEMO_ACCOUNTS}

    employees_by_code: dict[str, Employee] = {}
    for idx in range(1, 101):
        emp_code = f"NXR-{idx:04d}"
        if emp_code in demo_by_code:
            spec = demo_by_code[emp_code]
            emp = Employee(
                employee_code=emp_code,
                email=spec["email"],
                full_name=spec["full_name"],
                password_hash=hash_password(spec["password"]),
                role=spec["role"],
                status="active",
                title=spec["title"],
                department_id=depts[spec["dept_code"]].id,
                location=spec["location"],
                joined_at=today - timedelta(days=365 + idx * 5),
            )
        else:
            # Role distribution across remaining 95 employees -> total 1 CTO/mgr + 10 mgr + 4 hr + 4 it + 3 aud + 78 emp = 100
            if idx == 1:
                role, dept_code, title = "manager", "ENG", "VP of Engineering"
            elif 3 <= idx <= 11 and idx != 8:
                role = "manager"
                dept_code = dept_codes[idx % len(dept_codes)]
                title = f"{depts[dept_code].name} Manager"
            elif idx in {13, 14, 15}:
                role, dept_code, title = "hr_admin", "HR", "HR Specialist"
            elif idx in {17, 18, 19}:
                role, dept_code, title = "it_admin", "PLAT", "IT Support Engineer"
            elif idx in {21, 22}:
                role, dept_code, title = "auditor", "SEC", "Security Compliance Analyst"
            else:
                role = "employee"
                dept_code = dept_codes[idx % len(dept_codes)]
                title = f"{depts[dept_code].name} Associate"

            status_val = "active"
            if 85 <= idx <= 94:
                status_val = "onboarding"
            elif idx in {95, 96, 97}:
                status_val = "on_leave"
            elif idx in {98, 99, 100}:
                status_val = "offboarding"

            fn = first_names[(idx - 1) % len(first_names)]
            ln = last_names[(idx * 3) % len(last_names)]
            emp = Employee(
                employee_code=emp_code,
                email=f"user.{idx:04d}@nexora.example",
                full_name=f"{fn} {ln}",
                password_hash=bulk_hash,
                role=role,
                status=status_val,
                title=title,
                department_id=depts[dept_code].id,
                location=locations[idx % len(locations)],
                joined_at=(
                    today - timedelta(days=7 if status_val == "onboarding" else 90 + idx * 4)
                ),
            )

        db.add(emp)
        employees_by_code[emp_code] = emp

    db.flush()

    # Assign reporting managers
    manager_codes = [f"NXR-{i:04d}" for i in range(1, 12) if i != 8]
    for idx in range(2, 101):
        emp_code = f"NXR-{idx:04d}"
        emp = employees_by_code[emp_code]
        if emp_code in demo_by_code and "manager_code" in demo_by_code[emp_code]:
            emp.manager_id = employees_by_code[demo_by_code[emp_code]["manager_code"]].id
        elif emp.role == "manager":
            emp.manager_id = employees_by_code["NXR-0001"].id
        else:
            mgr_code = manager_codes[idx % len(manager_codes)]
            if mgr_code == emp_code:
                mgr_code = "NXR-0001"
            emp.manager_id = employees_by_code[mgr_code].id

    # 4. Projects & Assignments (8 projects)
    project_specs = [
        ("PRJ-CORE", "Nexora Core Platform", "ENG", "NXR-0002"),
        ("PRJ-CLOUD", "Zero-Trust Cloud Mesh", "PLAT", "NXR-0012"),
        ("PRJ-SOC2", "SOC2 Automation Suite", "SEC", "NXR-0016"),
        ("PRJ-HRIS", "PeoplePortal Modernization", "HR", "NXR-0008"),
        ("PRJ-FINOPS", "FinOps Ledger v2", "FIN", "NXR-0005"),
        ("PRJ-UIKIT", "Nexora Design System", "PROD", "NXR-0006"),
        ("PRJ-PORTAL", "Enterprise Customer Hub", "CS", "NXR-0007"),
        ("PRJ-AIOPS", "Internal Helpdesk Pilot", "ENG", "NXR-0002"),
    ]
    projects: list[Project] = []
    for p_code, p_name, d_code, lead_code in project_specs:
        p = Project(
            code=p_code,
            name=p_name,
            department_id=depts[d_code].id,
            lead_employee_id=employees_by_code[lead_code].id,
            status="active",
        )
        db.add(p)
        projects.append(p)
    db.flush()

    for idx in range(1, 101):
        emp = employees_by_code[f"NXR-{idx:04d}"]
        proj = projects[idx % len(projects)]
        db.add(
            ProjectAssignment(
                employee_id=emp.id,
                project_id=proj.id,
                assignment_role="Lead" if idx <= 11 else "Contributor",
                allocated_pct=100 if idx % 3 != 0 else 50,
                assigned_at=emp.joined_at,
            )
        )

    # 5. Onboarding records (for onboarding employees + sample recent hires: 25 rows)
    for idx in range(76, 101):
        emp = employees_by_code[f"NXR-{idx:04d}"]
        is_new = emp.status == "onboarding"
        db.add(
            OnboardingRecord(
                employee_id=emp.id,
                mentor_id=employees_by_code["NXR-0002"].id,
                status="in_progress" if is_new else "completed",
                laptop_provisioned=not is_new or (idx % 2 == 0),
                accounts_provisioned=not is_new,
                policy_acknowledged=not is_new,
                checklist_json=json.dumps(
                    {
                        "sso_enrolled": not is_new,
                        "vpn_configured": not is_new,
                        "hr_orientation": True,
                    }
                ),
                target_date=today + timedelta(days=14 if is_new else -30),
            )
        )

    # 6. GitHub-like Repos, Slack-like Channels, Internal Dashboards
    repo_specs = [
        ("nexora/core-api", "Core API", "private", "ENG", "Primary backend services for Nexora products."),
        ("nexora/web-portal", "Web Portal", "internal", "PROD", "Customer-facing TypeScript web portal."),
        ("nexora/infra-terraform", "Infra Terraform", "private", "PLAT", "Cloud infrastructure-as-code modules."),
        ("nexora/hr-analytics", "HR Analytics", "private", "HR", "Workforce planning and retention analytics."),
        ("nexora/sec-policies", "Security Policies", "internal", "SEC", "Compliance standards and security playbooks."),
        ("nexora/mobile-app", "Mobile App", "private", "ENG", "Cross-platform mobile client."),
    ]
    for slug, name, vis, d_code, desc in repo_specs:
        db.add(
            RepoWorkspace(
                slug=slug,
                name=name,
                visibility=vis,
                default_branch="main",
                owner_department_id=depts[d_code].id,
                description=desc,
            )
        )

    slack_specs = [
        ("#eng-platform", False, "Core engineering and platform architecture discussions", "ENG"),
        ("#it-helpdesk", False, "Tier-1/Tier-2 IT support triage and announcements", "PLAT"),
        ("#hr-people-ops", True, "HR operations and onboarding coordination", "HR"),
        ("#sec-incidents", True, "Restricted incident response coordination channel", "SEC"),
        ("#all-nexora", False, "Company-wide announcements and town halls", "HR"),
        ("#onboarding-cohort", False, "Q4 2026 new joiners cohort channel", "HR"),
    ]
    for ch_name, is_priv, topic, d_code in slack_specs:
        db.add(
            SlackChannel(
                workspace_name="nexora-hq",
                channel_name=ch_name,
                is_private=is_priv,
                topic=topic,
                department_id=depts[d_code].id,
            )
        )

    dash_specs = [
        ("eng-dora-metrics", "Engineering DORA Metrics", "engineering", "standard", "ENG"),
        ("it-service-sla", "IT Service Desk SLA", "it", "restricted", "PLAT"),
        ("hr-headcount-leave", "HR Headcount & Leave", "hr", "confidential", "HR"),
        ("fin-payroll-summary", "Finance Payroll Summary", "finance", "confidential", "FIN"),
        ("sec-audit-console", "Security Audit Console", "security", "restricted", "SEC"),
    ]
    for slug, name, cat, sens, d_code in dash_specs:
        db.add(
            InternalDashboard(
                slug=slug,
                name=name,
                category=cat,
                sensitivity=sens,
                owner_department_id=depts[d_code].id,
            )
        )

    # 7. Versioned Policy Documents
    policies = [
        ("POL-IT-ACCESS", "IT Access & Least-Privilege Policy", "it", "v2.0", date(2025, 6, 1), False, "Superseded access policy.", "Legacy v2.0 policy text."),
        ("POL-IT-ACCESS", "IT Access & Least-Privilege Policy", "it", "v2.1", date(2026, 3, 1), True, "All write/admin repo, Slack private channel, and restricted dashboard access requires IT Admin approval.", "Section 1: Least privilege by default. Section 2: Temporary access grants expire automatically within <= 720 hours."),
        ("POL-HR-LEAVE", "Nexora Annual & Sick Leave Policy", "hr", "v2.0", date(2025, 1, 1), False, "Superseded 2025 leave policy.", "Legacy v2.0 leave rules."),
        ("POL-HR-LEAVE", "Nexora Annual & Sick Leave Policy", "hr", "v3.0", date(2026, 1, 1), True, "Full-time employees receive 20 annual, 10 sick, and 6 casual leave days per calendar year.", "Section 1: Leave balances deduct upon manager/HR approval. Section 2: Self-approval is strictly forbidden."),
        ("POL-SEC-ONBOARD", "New Hire Security & Device Onboarding Standard", "security", "v1.4", date(2026, 4, 15), True, "New joiners must acknowledge security policy and complete MFA enrollment before repo write access.", "Section 1: Hardware provisioning. Section 2: Mandatory MFA & SSO activation."),
        ("POL-IT-INCIDENT", "IT Incident & Service Escalation Policy", "it", "v2.0", date(2026, 5, 1), True, "Sev-1 outages require IT Admin triage and incident log creation within 15 minutes.", "Section 1: Severity matrix. Section 2: Audit logging requirements."),
    ]
    for code, title, cat, ver, eff, active, summ, cont in policies:
        db.add(
            PolicyDocument(
                policy_code=code,
                title=title,
                category=cat,
                version=ver,
                effective_date=eff,
                is_active=active,
                summary=summ,
                content=cont,
            )
        )

    # 8. Permission Grants (active + temporary + pending)
    emp_demo = employees_by_code["NXR-0020"]
    it_admin = employees_by_code["NXR-0012"]
    hr_admin = employees_by_code["NXR-0008"]
    mgr_demo = employees_by_code["NXR-0002"]

    db.add(
        PermissionGrant(
            operation_id="seed-perm-0001",
            employee_id=emp_demo.id,
            resource_type="repo",
            resource_id="nexora/web-portal",
            permission_level="read",
            is_temporary=False,
            status="active",
            justification="Default team read access.",
            granted_by_id=it_admin.id,
        )
    )
    db.add(
        PermissionGrant(
            operation_id="seed-perm-0002",
            employee_id=emp_demo.id,
            resource_type="dashboard",
            resource_id="it-service-sla",
            permission_level="read",
            is_temporary=True,
            expires_at=now + timedelta(hours=48),
            status="active",
            justification="Temporary 48h triage dashboard access.",
            granted_by_id=it_admin.id,
        )
    )
    pending_grant = PermissionGrant(
        operation_id="seed-perm-0003",
        employee_id=emp_demo.id,
        resource_type="repo",
        resource_id="nexora/core-api",
        permission_level="write",
        is_temporary=False,
        status="pending_approval",
        justification="Needs write access for Q4 API reliability sprint.",
    )
    db.add(pending_grant)
    db.flush()

    db.add(
        ApprovalRequest(
            operation_id="seed-appr-0001",
            target_type="permission_grant",
            target_id=pending_grant.id,
            requester_id=emp_demo.id,
            required_role="it_admin",
            status="pending",
        )
    )

    offboarding_emp = employees_by_code["NXR-0098"]
    db.add(
        PermissionGrant(
            operation_id="seed-perm-0004",
            employee_id=offboarding_emp.id,
            resource_type="repo",
            resource_id="nexora/core-api",
            permission_level="read",
            is_temporary=False,
            status="active",
            justification="Legacy engineering repo grant prior to offboarding.",
            granted_by_id=it_admin.id,
        )
    )

    # 9. Leave Balances (100 employees x 3 types = 300 rows) + Leave Requests
    for idx in range(1, 101):
        emp = employees_by_code[f"NXR-{idx:04d}"]
        for l_type, ent, used in [("annual", 20.0, float(idx % 6)), ("sick", 10.0, float(idx % 3)), ("casual", 6.0, float(idx % 2))]:
            db.add(
                LeaveBalance(
                    employee_id=emp.id,
                    leave_type=l_type,
                    year=2026,
                    entitled_days=ent,
                    used_days=used,
                    pending_days=0.0,
                    remaining_days=ent - used,
                )
            )

    approved_leave = LeaveRequest(
        operation_id="seed-leave-0001",
        employee_id=emp_demo.id,
        leave_type="casual",
        start_date=date(2026, 11, 10),
        end_date=date(2026, 11, 10),
        days_requested=1.0,
        reason="Personal errand",
        status="approved",
        reviewer_id=mgr_demo.id,
        reviewed_at=now - timedelta(days=10),
    )
    db.add(approved_leave)
    db.flush()

    db.add(
        ApprovalRequest(
            operation_id="seed-appr-0002",
            target_type="leave_request",
            target_id=approved_leave.id,
            requester_id=emp_demo.id,
            required_role="manager",
            status="approved",
            approver_id=mgr_demo.id,
            decision_reason="Approved within team capacity.",
            decided_at=now - timedelta(days=10),
        )
    )

    # 10. Service Health & Incident Logs
    services_seed = [
        ("sso-gateway", "identity", "healthy", 22, 99.98, "Platform & IT Infrastructure"),
        ("vpn-concentrator", "network", "degraded", 185, 99.10, "Platform & IT Infrastructure"),
        ("nexora-git", "devtools", "healthy", 35, 99.95, "Core Engineering"),
        ("nexora-slack", "collaboration", "healthy", 41, 99.92, "Platform & IT Infrastructure"),
        ("hris-portal", "hr", "healthy", 54, 99.90, "People & HR Operations"),
        ("payroll-ledger", "finance", "healthy", 48, 99.99, "Finance & Procurement"),
    ]
    for s_name, cat, st, lat, up, owner in services_seed:
        db.add(
            ServiceHealth(
                service_name=s_name,
                category=cat,
                status=st,
                latency_ms=lat,
                uptime_pct=up,
                owner_team=owner,
            )
        )

    incidents_seed = [
        ("INC-2026-041", "vpn-concentrator", "sev2", "open", "Elevated TLS handshake latency on Bengaluru VPN gateway.", now - timedelta(hours=3), None),
        ("INC-2026-039", "sso-gateway", "sev3", "resolved", "Brief SAML metadata cache refresh spike resolved.", now - timedelta(days=4), now - timedelta(days=4, hours=-1)),
        ("INC-2026-034", "nexora-git", "sev3", "resolved", "Webhook worker queue backlog cleared after restart.", now - timedelta(days=12), now - timedelta(days=12, hours=-2)),
    ]
    for code, svc, sev, st, summ, started, resolved in incidents_seed:
        db.add(
            IncidentLog(
                incident_code=code,
                service_name=svc,
                severity=sev,
                status=st,
                summary=summ,
                started_at=started,
                resolved_at=resolved,
            )
        )

    # 11. IT Tickets & Ticket History (12 tickets)
    ticket_specs = [
        ("NXR-TKT-1001", emp_demo.id, it_admin.id, "vpn_network", "high", "in_progress", "VPN packet loss on macOS client", "Intermittent drops when connecting to BLR gateway."),
        ("NXR-TKT-1002", emp_demo.id, it_admin.id, "access", "medium", "pending_approval", "Write access request for nexora/core-api", "Linked to seed-perm-0003."),
        ("NXR-TKT-1003", employees_by_code["NXR-0085"].id, it_admin.id, "hardware", "medium", "open", "New hire laptop setup", "Pending workstation imaging for onboarding cohort."),
        ("NXR-TKT-1004", employees_by_code["NXR-0086"].id, hr_admin.id, "hr_ops", "low", "open", "HR orientation schedule inquiry", "Needs Q4 onboarding session invite."),
        ("NXR-TKT-1005", employees_by_code["NXR-0025"].id, it_admin.id, "mfa_sso", "high", "resolved", "Hardware security key re-registration", "Completed YubiKey enrollment."),
    ]
    for i in range(6, 13):
        req_emp = employees_by_code[f"NXR-{20 + i:04d}"]
        ticket_specs.append(
            (
                f"NXR-TKT-{1000 + i}",
                req_emp.id,
                it_admin.id,
                "software",
                "low" if i % 2 == 0 else "medium",
                "open" if i % 3 == 0 else "resolved",
                f"Developer IDE license renewal #{i}",
                "Synthetic software provisioning request.",
            )
        )

    for code, req_id, ass_id, cat, prio, st, title, desc in ticket_specs:
        t = ITTicket(
            ticket_code=code,
            operation_id=f"seed-{code.lower()}",
            requester_id=req_id,
            assignee_id=ass_id,
            category=cat,
            priority=prio,
            status=st,
            title=title,
            description=desc,
        )
        db.add(t)
        db.flush()
        db.add(
            TicketHistory(
                ticket_id=t.id,
                actor_id=req_id,
                event_type="created",
                from_status=None,
                to_status="open",
                note="Synthetic seed ticket created.",
            )
        )

    # 12. Sample Agent Sessions, Execution Plans, Workflow States, Action Receipts, Audit Events
    sess = AgentSessionRecord(
        trueforge_session_id="tf-seed-session-0001",
        employee_id=emp_demo.id,
        agent_name="accesspilot-helpdesk",
        status="completed",
        title="Synthetic VPN triage & repo access inquiry",
    )
    db.add(sess)
    db.flush()

    db.add(
        ExecutionPlan(
            session_record_id=sess.id,
            plan_code="PLAN-SEED-0001",
            goal="Verify VPN service health and log IT ticket.",
            steps_json=json.dumps(["Check service health", "Inspect incident logs", "Create IT ticket"]),
            status="completed",
        )
    )
    db.add(
        WorkflowState(
            session_record_id=sess.id,
            operation_id="seed-wf-0001",
            current_step=3,
            total_steps=3,
            state="completed",
            context_json=json.dumps({"ticket_code": "NXR-TKT-1001"}),
        )
    )
    db.add(
        ActionReceipt(
            operation_id="seed-rcpt-0001",
            session_record_id=sess.id,
            adapter_name="nexora_itsm_adapter",
            action_name="create_it_ticket",
            target_resource="ticket:NXR-TKT-1001",
            status="succeeded",
            payload_json=json.dumps({"category": "vpn_network"}),
            result_json=json.dumps({"ticket_code": "NXR-TKT-1001"}),
        )
    )
    db.add(
        AuditEvent(
            correlation_id="seed-corr-0001",
            operation_id="seed-rcpt-0001",
            actor_id=emp_demo.id,
            actor_role=emp_demo.role,
            action="seed.initialize",
            resource_type="company",
            resource_id="nexora-technologies",
            outcome="success",
            details_json=json.dumps({"employees": 100}),
        )
    )

    db.commit()
    return {
        "employees": 100,
        "departments": len(dept_specs),
        "projects": len(project_specs),
        "repos": len(repo_specs),
        "slack_channels": len(slack_specs),
        "dashboards": len(dash_specs),
        "policies": len(policies),
        "leave_balances": 300,
        "tickets": len(ticket_specs),
    }


def main() -> None:
    settings = get_settings()
    if not settings.is_local_dev_or_test:
        raise SystemExit(
            f"Refusing to seed when APP_ENV={settings.app_env}. Local dev/test only."
        )
    with get_session_factory()() as db:
        summary = seed_nexora_data(db, settings=settings)
        print(json.dumps({"status": "ok", "company": "Nexora Technologies", "summary": summary}))


if __name__ == "__main__":
    main()
