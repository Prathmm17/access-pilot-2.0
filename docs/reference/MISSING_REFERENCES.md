# Missing & Pending References

This file tracks external specifications, templates, and schemas required by **AccessPilot AI 2.0**, recording what is verified vs. still missing so requirements are never invented.

---

## 1. Code Relay 5.0 — Official Problem Statement 02 & Track Guidelines

- **Status:** **RESOLVED (2026-12-06)**
- **Source:** Official Code Relay 5.0 *Web2 Track: Agentic AI & Automation* Guidelines PDF (3 pages, reviewed and extracted).
- **Saved Reference:** [CODE_RELAY_5_PS02_GUIDELINES.md](CODE_RELAY_5_PS02_GUIDELINES.md)
- **Architecture Cross-Check:** [PS02_ARCHITECTURE_CROSSCHECK.md](PS02_ARCHITECTURE_CROSSCHECK.md)

---

## 2. Official Submission Templates (Pitch Deck & Agent Card)

- **Status:** **MISSING** (referenced on Page 3 of the official PDF, not yet provided in `docs/reference/`).
- **Missing Files:**
  1. **Official Pitch Deck Template** (PDF, max 10 slides, max 10 MB; required slides: Agent workflow, Architecture, TrueForge capability map, Failure Drill, Feasibility).
  2. **Official Agent Card Template** (1-page PDF, saved as `AgentCard_<TeamName>.pdf`).
- **Impact:** Does not block Phase 1A backend/TrueForge verification, but blocks preparing final Unstop Round 1 submission artifacts.
- **Action Required:** Download the official Pitch Deck and Agent Card templates from the Code Relay 5.0 / Unstop portal and place them in `docs/reference/`.

---

## 3. Live TrueForge OpenAPI Schema (`openapi.json`) & Quickstart Verification

- **Status:** **PENDING LOCAL CAPTURE** (TrueForge runtime not installed or booted in Phase 0, as dependency installation is deferred past Phase 0).
- **Expected Sources:**
  - `GET /api/openapi.json` from a running `@truefoundry/trueforge` instance (or `truefoundry/trueforge` repository `.github/fern/openapi/openapi.json`)
  - Official quickstart documentation at `trueforge.dev/quickstart`
- **Impact:** Exact HTTP request/response payload schemas for sessions, turns, sub-agents, memory, and HITL approval checkpoints must be captured and saved to `docs/reference/trueforge-openapi.json` in Phase 1A before implementing `gateway/` or `agent-config/`.
