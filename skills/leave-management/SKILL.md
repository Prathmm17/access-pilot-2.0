---
name: leave-management
description: Leave eligibility inspection, balance verification against POL-HR-LEAVE, Shadow simulation, and HITL-approved leave submission.
version: 1.0.0
owner: AccessPilot AI — Team CTRL FREAKS
category: hr-leave
required_mcp_tools:
  - workflow_start_execution_plan
  - hr_get_my_profile
  - hr_get_my_leave_summary
  - hr_list_policies
  - it_simulate_permission_change
  - guardian_evaluate_plan
  - hr_submit_leave_request
  - workflow_record_step
  - workflow_get_execution_status
  - proof_verify_execution
hitl_tools:
  - hr_submit_leave_request
inputs:
  - leave_type (annual | sick | casual | parental)
  - start_date (YYYY-MM-DD)
  - end_date (YYYY-MM-DD)
  - reason (non-empty string)
outputs:
  - plan_code
  - leave_request_id
  - remaining_balance
  - manager_approval_status
  - receipt_code
---

# Leave Management Skill

## Purpose & Activation Triggers

Use when an employee queries remaining leave balances, validates PTO eligibility against company HR rules (`POL-HR-LEAVE`), or submits a leave request requiring manager/HR approval.

## Input Requirements

- Authenticated employee identity (`hr_get_my_profile`).
- Explicit `leave_type`, `start_date`, `end_date`, and `reason`. Never invent travel or leave dates when omitted.

## Procedural Guidance

1. Start `workflow_start_execution_plan(workflow_type="leave_management", ...)`.
2. Verify employee status & reporting manager (`hr_get_my_profile`), current balances (`hr_get_my_leave_summary`), and active `POL-HR-LEAVE` rules (`hr_list_policies`).
3. Run Shadow simulation (`it_simulate_permission_change(action_type="leave_request", ...)`) and Guardian check (`guardian_evaluate_plan`) to confirm sufficient days and date validity without mutating DB state.
4. Record Stage 1 (`identity_verified`, `balance_inspected`, `policy_checked`, `plan_prepared`).
5. Submit via HITL-gated `hr_submit_leave_request` (manager/HR human approval required via TrueForge checkpoint).
6. Independently re-check `hr_get_my_leave_summary`, generate Proof of Work (`proof_verify_execution`), and finalize (`post_verified` -> `workflow_completed`).

## Failure Handling

- **Insufficient Leave Balance / Overlapping Dates:** Stop before HITL bridge creation, report exact shortfall from `hr_get_my_leave_summary`, and record workflow failure/cancellation cleanly.
- **Manager Rejection:** Preserve leave balance untouched, record `rejected`, and report manager decision note verbatim.

## Safety Boundaries

- Employees cannot self-approve leave requests or view peer employees' private leave histories or salaries.
- Authoritative `POL-HR-LEAVE` limits and balance arithmetic are enforced deterministically by backend services.

## Expected Outputs

Final report citing `plan_code`, `POL-HR-LEAVE` version, requested days vs verified balance, manager approval status, and `receipt_code`.
