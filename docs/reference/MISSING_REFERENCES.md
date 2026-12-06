# Missing & Pending References

This file records external specifications and reference materials that were **not present** in `docs/reference/` during Phase 0 initialization, in compliance with the rule to never invent or assume missing specification contents.

## 1. Code Relay 5.0 — Official Problem Statement 02 Guidelines

- **Status:** **MISSING** (not present in workspace at Phase 0 initialization on 2026-12-06).
- **Expected Location:** `docs/reference/` (e.g., `code-relay-5.0-ps02.pdf` or markdown export).
- **Impact:**
  - Exact hackathon judging rubric weights, submission format, demo time limits, and any mandatory dataset/API constraints from IIT Bhubaneswar Code Relay 5.0 organizers cannot yet be verified against primary source text.
  - All current scope items in `PROJECT_SPEC.md` and `DEVELOPMENT_ROADMAP.md` are derived from the stated problem title (*Problem Statement 02: Internal Helpdesk Agent*) and Team CTRL FREAKS' engineering requirements, and are explicitly tagged as **pending confirmation once the official PS-02 document is added**.
- **Action Required:** Place the official Code Relay 5.0 PS-02 document in `docs/reference/` and reconcile `PROJECT_SPEC.md` before Phase 1 feature freeze.

## 2. Live TrueForge OpenAPI Schema (`openapi.json`)

- **Status:** **PENDING LOCAL CAPTURE** (TrueForge runtime not installed or booted in Phase 0, as dependency installation is deferred past Phase 0).
- **Expected Source:** `GET /api/openapi.json` from a running `npx @truefoundry/trueforge` instance or the official `truefoundry/trueforge` repository (`.github/fern/openapi/openapi.json`).
- **Impact:** Exact HTTP request/response payload schemas for sessions, turns, and approval checkpoints must be captured and saved to `docs/reference/trueforge-openapi.json` before implementing `gateway/` integration in Phase 1/2.
