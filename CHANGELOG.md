# Changelog — AccessPilot AI 2.0

All notable changes to this project will be documented in this file.

## [0.1.2] - 2026-12-06 (Official Code Relay 5.0 PS-02 Extraction & Cross-Check)

### Added
- Extracted official Code Relay 5.0 Web2 Track / Problem Statement 02 requirements, TrueForge capability rubric, ground rules, judging weights, and submission specs into `docs/reference/CODE_RELAY_5_PS02_GUIDELINES.md`.
- Added architectural compliance cross-check and Phase 1A readiness assessment in `docs/reference/PS02_ARCHITECTURE_CROSSCHECK.md`.

### Updated
- Updated `docs/reference/MISSING_REFERENCES.md` to mark PS-02 guidelines as resolved while tracking missing Pitch Deck/Agent Card templates and pending TrueForge OpenAPI schema capture.
- Updated `PROJECT_STATUS.md` with Phase 1A readiness and remaining blockers.

## [0.1.1] - 2026-12-06 (Phase 0 Independent QA Audit Fixes)

### Fixed
- Removed non-ASCII em-dash characters from `scripts/start-dev.ps1`, `scripts/run-tests.ps1`, and `scripts/reset-db.ps1` that caused Windows PowerShell 5.1 `ParserError` without UTF-8 BOM.
- Added `.gitattributes` to normalize line endings across Windows (`.ps1`/`.bat`/`.cmd` CRLF) and Linux CI (`LF`).
- Expanded `.gitignore` and `scripts/reset-db.ps1` to cover SQLite sidecar files (`*-wal`, `*-shm`, `*-journal`).
- Hardened forbidden-file checks in `.github/workflows/ci.yml` and `scripts/run-tests.ps1` (`.env.eval` and SQLite journal variants, `GEMINI.md` 24 KB limit check, and `gateway/package.json` parity).
- Aligned `TEST_PLAN.md` Windows execution command with `-ExecutionPolicy Bypass`.

### Added
- Independent Phase 0 QA & architecture audit report in `docs/verification/phase-00.md`.

## [0.1.0] - 2026-12-06 (Phase 0: Governance, Architecture & Skeleton)

### Added
- Initialized Git repository on `main`.
- Created modular monorepo structure: `frontend/`, `backend/`, `gateway/`, `mcp-servers/`, `agent-config/`, `skills/`, `tests/`, `evaluation/`, `scripts/`, `docs/`, `docs/reference/`, `docs/verification/`, `infra/`.
- Added persistent Antigravity workspace rules in `GEMINI.md` using the documented directory-based rule format.
- Added core project documentation: `README.md`, `PROJECT_SPEC.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`, `SECURITY.md`, `TEST_PLAN.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`.
- Added `.env.example`, `.gitignore`, and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
- Added Windows-reproducible operational scripts (`scripts/start-dev.ps1`, `scripts/run-tests.ps1`, `scripts/reset-db.ps1`).
- Recorded missing Code Relay 5.0 PS-02 reference documents in `docs/reference/MISSING_REFERENCES.md` and verified TrueForge ecosystem facts in `docs/reference/TRUEFORGE_REFERENCE.md`.
- Added Phase 0 verification log in `docs/verification/PHASE_0_VERIFICATION.md`.
