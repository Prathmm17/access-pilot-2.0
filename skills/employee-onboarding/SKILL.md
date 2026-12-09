---
name: employee-onboarding
description: Department-aware new-hire onboarding verification, baseline resource provisioning, partial-failure detection, and Time Machine recovery against POL-SEC-ONBOARD.
version: 1.0.0
owner: AccessPilot AI — Team CTRL FREAKS
category: hr-onboarding
required_mcp_tools:
  - workflow_start_execution_plan
  - hr_get_my_profile
  - hr_search_directory
  - hr_get_onboarding_status
  - hr_list_policies
  - it_simulate_permission_change
  - guardian_evaluate_plan
  - hr_provision_onboarding_resources
  - hr_update_onboarding_status
  - ticketing_create_ticket
  - tm_propose_rollback
  - workflow_record_step
  - workflow_get_execution_status
  - proof_verify_execution
hitl_tools:
  - hr_provision_onboarding_resources
  - hr_update_onboarding_status
inputs:
  - target_employee_identifier (employee_code or email)
  - provision_laptop (boolean, optional)
  - provision_accounts (boolean, optional)
  - department_overrides (bounded list only if authorized)
outputs:
  - plan_code
  - onboarding_record_status
  - provisioned_resources
  - escalation_tickets_or_rollback_plan
  - receipt_code
---

# Employee Onboarding Skill

## Purpose & Activation Triggers

Activate when HR Administrators or authorized IT Administrators request onboarding inspection, workstation/account provisioning, or remediation of stalled new-hire checklists for Nexora Technologies employees.

## Input Requirements

- Exact `target_employee_identifier` (`NXR-XXXX` or `@nexora.example` email).
- Authenticated `hr_admin` or `it_admin` session context (`employee` role cannot provision other users).

## Procedural Guidance

1. Initialize `workflow_start_execution_plan(workflow_type="employee_onboarding", ...)`.
2. Inspect target identity & onboarding checklist via `hr_get_onboarding_status` and `hr_search_directory`.
3. Fetch `POL-SEC-ONBOARD` via `hr_list_policies`, simulate impact via `it_simulate_permission_change(action_type="onboarding_provision", ...)`, and obtain advisory `guardian_evaluate_plan` review.
4. Check for already-completed onboarding (`duplicate onboarding` guard): if laptop and baseline accounts are already provisioned, report existing state without re-provisioning.
5. Record Stage 1 (`onboarding_read`, `department_requirements_inspected`, `policy_checked`, `plan_prepared`).
6. Request HITL approval for `hr_provision_onboarding_resources` (and/or `hr_update_onboarding_status`).
7. On partial provisioning failure, call `tm_propose_rollback` if completed steps should be compensated, escalate unfinished hardware/manual steps via `ticketing_create_ticket`, and mark workflow `partially_completed`.
8. Re-read `hr_get_onboarding_status` independently (`post_verified`), verify Proof of Work (`proof_verify_execution`), and report exact status.

## Failure Handling

- **Unauthorized Role:** Fail closed (`403`) if requester is not `hr_admin` or `it_admin`.
- **Policy Missing / Stale Version:** Abort provisioning (`409`) and alert admin.
- **Partial Failure (e.g., accounts succeed, laptop step fails):** Never claim full onboarding completion; log action journal, propose compensation (`tm_propose_rollback`) or follow-up ticket, and set `partially_completed`.

## Safety Boundaries

- Onboarding baseline grants strictly adhere to least-privilege department templates (`POL-SEC-ONBOARD`).
- Never copy peer salary, payroll, or confidential HR notes into prompts, summaries, or memory.

## Expected Outputs

Structured onboarding settlement listing `plan_code`, employee code, `POL-SEC-ONBOARD` version, provisioned vs pending items, any created remediation ticket or Time Machine journal codes, and `ExecutionProofReceipt`.
