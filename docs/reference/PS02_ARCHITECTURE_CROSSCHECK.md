# Architecture Cross-Check Against Official PS-02 Guidelines

**Date:** 2026-12-06  
**Baseline Documents Audited:** `PROJECT_SPEC.md`, `ARCHITECTURE.md`, `SECURITY.md`, `DEVELOPMENT_ROADMAP.md`, `TEST_PLAN.md`, `GEMINI.md`, `.env.example`  
**Reference Standard:** [CODE_RELAY_5_PS02_GUIDELINES.md](CODE_RELAY_5_PS02_GUIDELINES.md)

---

## 1. Compliance Matrix

| Official Requirement | Current Project State | Status | Gap / Action Required |
| :--- | :--- | :--- | :--- |
| **PS-02 Domain:** IT & HR requests (access, leave, onboarding) across internal tools with per-user permissions | `PROJECT_SPEC.md` covers IT access/tickets/MFA + HR policy/leave/onboarding and RBAC (`employee`, `approver`, `auditor`). | **Aligned** | Ensure **onboarding** is treated as a first-class multi-step workflow (not only Q&A) alongside access and leave. |
| **TrueForge Official Runtime** | Enforced in `GEMINI.md` and `ARCHITECTURE.md` (`@truefoundry/trueforge`, `@truefoundry/trueforge-sdk`, `@truefoundry/trueforge-ui`, HTTP API). | **Aligned** | Capture live `openapi.json` and verify `trueforge.dev/quickstart` in Phase 1A before `gateway/` implementation. |
| **5+ Steps Across 2+ Tools/Data Sources** (plan -> act -> failure recovery -> approval -> <2 min report) | Architecture has `mcp-servers/` (IT + HR) and `backend/`, plus approval flow, but `PROJECT_SPEC.md` does not yet formalize an explicit 5+ step workflow, failure recovery path, or <2 min actionable final report. | **Gap (Design)** | Reconcile `PROJECT_SPEC.md` and `ARCHITECTURE.md` in Phase 1A to define concrete 5+ step end-to-end flows, explicit failure-recovery drills, and structured <2-minute operator/user report schema. |
| **Avoid "Generic Q&A / Plain RAG" Disqualification** | `PROJECT_SPEC.md` mentions KB Q&A + ticket/access/HR mutations; however, emphasis must remain on autonomous multi-step action + approvals. | **Partial Gap** | Explicitly frame AccessPilot AI 2.0 around autonomous multi-step IT/HR orchestration, never a Q&A-only bot. |
| **4 of 6 TrueForge Capabilities (01 Tool Approval COMPULSORY)** + "where used & why agent fails without it" | Currently `01 Tool Approval` and `05 MCP Tools & Skills` (`SKILL.md`) are explicitly planned. `02 Sub-Agents`, `03 Memory`, `04 Context Engineering`, and `06 Sandboxed Code Execution` are not yet formally selected/mapped. | **Gap (Design)** | Before Phase 1 freeze / Phase 2 config, select and document **4+ capabilities** (e.g., `01 Tool Approval` + `05 MCP Tools & Skills` + two or more of `02 Sub-Agents`, `03 Memory`, `04 Context Engineering`, `06 Sandboxed Code Execution`) with exact workflow placement and failure rationale. |
| **Model Declaration & Round 1 Free-Tier Rule** | `.env.example` currently sets `LLM_PROVIDER=openai`, `LLM_MODEL=gpt-4o-mini` as placeholder defaults without documenting Round 1 free-tier/open-source model choice and rationale (cost, speed, local/privacy). | **Gap (Config/Doc)** | Update model routing documentation and `.env.example` defaults/comments in Phase 1A to reflect a Round-1-compliant free-tier or open-source model option (while staying provider-agnostic via TrueForge). |
| **Synthetic Data & No Committed API Keys** | Strictly enforced in `GEMINI.md`, `SECURITY.md`, `.gitignore`, `.github/workflows/ci.yml`, and `scripts/run-tests.ps1`. | **Aligned** | Maintain enforcement across all future phases. |
| **Round 1 Prototype Deliverables** (Pitch Deck, Agent Card, 3-min Demo Video with 1 live approval + final report, GitHub repo) | GitHub repo initialized; Pitch Deck and Agent Card templates are external organizer files not yet in `docs/reference/`. | **Pending Templates** | Obtain official Pitch Deck and Agent Card templates from organizers/Unstop and add deliverable tasks to later phase tracking. |

---

## 2. Phase 1A Readiness Assessment

- **Can we start Phase 1A (TrueForge Verification & Backend Specification Reconciliation)?** **YES — conditionally ready for Phase 1A ONLY** (specifically: TrueForge verification + `PROJECT_SPEC.md`/`ARCHITECTURE.md` reconciliation + backend foundation), provided the following Phase 1A entry/exit items are respected:
  1. Do **not** begin coding `gateway/` or `mcp-servers/` until live TrueForge OpenAPI (`docs/reference/trueforge-openapi.json`) is captured and `trueforge.dev/quickstart` is verified.
  2. Reconcile `PROJECT_SPEC.md` and `ARCHITECTURE.md` early in Phase 1A to lock:
     - The **4+ TrueForge capabilities** (including compulsory `01 Tool Approval`) with *where used* and *why the agent fails without it*
     - Concrete **5+ step** IT/HR workflows across **2+ MCP tools/data sources** with **failure recovery** and a **<2-minute actionable report**
     - Round-1 **free-tier / open-source LLM provider** declaration
  3. Keep official Pitch Deck template & Agent Card template tracked as external submission blockers in `MISSING_REFERENCES.md` until provided.
