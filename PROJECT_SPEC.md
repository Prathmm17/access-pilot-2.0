# Project Specification — AccessPilot AI 2.0

**Event:** Code Relay 5.0, IIT Bhubaneswar  
**Problem Statement:** Problem Statement 02 — Internal Helpdesk Agent  
**Team:** CTRL FREAKS  
**Version:** 0.1.0 (Phase 0 Baseline)

> [!IMPORTANT]
> Official Code Relay 5.0 Problem Statement 02 guidelines were not present in `docs/reference/` at Phase 0 initialization (see [MISSING_REFERENCES.md](docs/reference/MISSING_REFERENCES.md)). Scope items below reflect Team CTRL FREAKS' architectural baseline and must be reconciled once the official PS-02 PDF is added.

---

## 1. Problem & Objective

Enterprise employees waste substantial time navigating fragmented IT portals, HR policy PDFs, and manual ticket queues for routine requests (password/MFA resets, software access, VPN/device troubleshooting, leave balance inquiries, onboarding steps, and policy clarifications). Meanwhile, IT/HR service desks are overloaded with repetitive Tier-1 tickets while still needing strict governance over privileged actions.

**AccessPilot AI 2.0** solves this by delivering an autonomous internal IT & HR helpdesk agent built on the **TrueForge** runtime, backed by deterministic policy enforcement, verifiable knowledge retrieval, MCP tool execution, and mandatory human-in-the-loop (HITL) approvals for sensitive state changes.

---

## 2. Target Personas (Synthetic Enterprise Roles)

| Persona | Role Code | Capabilities |
| :--- | :--- | :--- |
| **Employee** | `employee` | Ask IT/HR policy questions, diagnose common IT issues, submit/track own IT & HR tickets, request software access or leave info (own records only). |
| **IT / HR Approver** | `approver` (`it_admin`, `hr_admin`) | Review and approve/reject pending HITL action requests, view department queues, triage escalated tickets, inspect audit trails. |
| **System Auditor** | `auditor` | Read-only access to security audit logs, approval decisions, and agent session trace summaries. |

*Authorization is always enforced by `backend/` and `mcp-servers/` based on verified user identity—never by LLM prompt instructions.*

---

## 3. Core Functional Scope

### 3.1 IT Helpdesk Workflows
1. **IT Knowledge & Runbook Assistance:** Grounded troubleshooting for VPN, SSO/MFA, Wi-Fi, email, and workstation policies using synthetic internal KB documents with citations.
2. **Ticket Lifecycle Management:** Create, search, update status, and escalate IT tickets persisted in SQLite (`backend/`).
3. **Access & Provisioning Requests (HITL-Gated):** Request software licenses, group memberships, or MFA/password reset initiation—automatically paused for approver confirmation before mutation.

### 3.2 HR Helpdesk Workflows
1. **HR Policy Q&A:** Grounded answers on synthetic leave policy, expense reimbursement, remote work rules, and onboarding checklists with section citations.
2. **Self-Service HR Queries (Scoped):** Read-only lookup of the authenticated employee's synthetic leave balance, holiday calendar, and onboarding status.
3. **Sensitive HR Requests (HITL-Gated):** Submit leave/benefit exceptions or HR escalations requiring human approver confirmation.

### 3.3 Agent Runtime & Governance
1. **TrueForge Runtime Execution:** Multi-turn conversations, tool invocation, context management, session persistence, and HITL checkpoints handled exclusively by TrueForge.
2. **Approval Inbox & Audit Log:** Every tool call and approval decision (approved/rejected, actor, timestamp, rationale) is recorded in an immutable audit table in `backend/`.
3. **Confidence & Escalation:** When a policy is ambiguous, unauthorized, or outside tool capabilities, the agent escalates to a human ticket instead of guessing.

---

## 4. Non-Functional Requirements

- **Security:** Zero secrets in `frontend/`; strict RBAC in `backend/`; prompt-injection-resilient tool boundaries; synthetic data only.
- **Reliability & Auditability:** Structured JSON logging with correlation IDs across `frontend/`, `gateway/`, `backend/`, and `mcp-servers/`.
- **Reproducibility:** Deterministic Windows setup, startup, test, and database reset scripts in `scripts/`.
- **Observability & Evaluation:** Golden evaluation suite in `evaluation/` measuring groundedness, tool correctness, authorization enforcement, and HITL gate compliance (never fabricated).

---

## 5. Out of Scope (Phase 0 & MVP Guardrails)

- Real Active Directory / Okta / Workday production credentials or live PII.
- Replacing TrueForge with a custom agent loop.
- Unrequested multi-tenant cloud SaaS billing or production Kubernetes deployment before core MVP verification.
