# Phase 0 Independent QA & Architecture Audit (`phase-00.md`)

**Project:** AccessPilot AI 2.0 (Team CTRL FREAKS — Code Relay 5.0, IIT Bhubaneswar, PS-02)  
**Audit Date:** 2026-12-06  
**Reviewer Role:** Independent Senior Software Architect & QA Reviewer  
**Verdict:** **PASS** *(Phase 0 skeleton, governance, security posture, and Windows scripts verified; Phase 1 remains blocked on external references/OpenAPI capture noted below and has NOT been started)*

---

## 1. Verification Matrix & Evidence

| # | Audit Criterion | Status | Observed Evidence |
| :--- | :--- | :--- | :--- |
| 1 | **All required directories & documentation exist** | **PASS** | Verified presence of `frontend/`, `backend/`, `gateway/`, `mcp-servers/`, `agent-config/`, `skills/`, `tests/`, `evaluation/`, `scripts/`, `docs/`, `docs/reference/`, `docs/verification/`, `infra/`, `.github/workflows/ci.yml`, `README.md`, `PROJECT_SPEC.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`, `SECURITY.md`, `TEST_PLAN.md`, `CHANGELOG.md`, `PROJECT_STATUS.md`, `.env.example`, `.gitignore`, `.gitattributes`, and `GEMINI.md`. |
| 2 | **Clear separation of responsibilities** | **PASS** | `ARCHITECTURE.md`, `GEMINI.md`, and module `README.md` files clearly separate: `frontend/` (React/Vite/Tailwind UI, zero secrets), `backend/` (FastAPI/SQLAlchemy/SQLite/Alembic system of record, auth, RBAC, HITL policy state, audit logs), `gateway/` (TypeScript `@truefoundry/trueforge-sdk` HTTP/SSE bridge), `mcp-servers/` (IT & HR MCP tool servers enforcing identity/RBAC boundaries), and **TrueForge** (`@truefoundry/trueforge` production agent runtime; Google Antigravity strictly dev-only). |
| 3 | **Mandatory hackathon requirements recorded** | **PASS** | `docs/reference/MISSING_REFERENCES.md` explicitly records that the official Code Relay 5.0 Problem Statement 02 document was absent from `docs/reference/` at Phase 0 start, and marks organizer rubric/constraints as pending rather than inventing them. |
| 4 | **Secrets & local database files ignored by Git** | **PASS (after fix)** | `git ls-files` confirms zero `.env` or database files tracked. `git check-ignore -v` verified `.env`, `.env.local`, `.env.eval`, `backend/test.db`, `backend/test.db-wal`, `backend/test.db-shm`, `backend/test.sqlite3-journal`, and `data/test.txt` are ignored, while `.env.example` is NOT ignored. |
| 5 | **Workspace rules valid per Antigravity docs** | **PASS** | Checked against `C:\Users\hp\.gemini\antigravity\builtin\skills\agy-customizations\docs\rules.md`: `GEMINI.md` is placed at repository root, uses Markdown without YAML frontmatter (`starts with ---: False`), and is `3,912` bytes (well under the `24,000`-byte cap). |
| 6 | **No fabricated APIs, fake functionality, or unnecessary dependencies** | **PASS** | No `node_modules/`, `.venv/`, `package.json`, or `requirements.txt` exist in Phase 0. `docs/reference/TRUEFORGE_REFERENCE.md` and `ARCHITECTURE.md` only cite high-level TrueForge routes (`/api/*`, `/api/openapi.json`, `/healthz`) and defer exact endpoint contracts to live OpenAPI capture in Phase 1. Unimplemented Phase 1–3 tests in `scripts/run-tests.ps1` and `.github/workflows/ci.yml` explicitly report `[SKIP]` rather than passing falsely. |
| 7 | **Startup and testing instructions reproducible** | **PASS (after fix)** | After fixing UTF-8/Windows-1252 parsing defects in `scripts/*.ps1` and aligning `TEST_PLAN.md`, all three Windows scripts (`start-dev.ps1 -CheckOnly`, `run-tests.ps1`, `reset-db.ps1`) parse cleanly and exit `0`. |

---

## 2. Genuine Defects Found During Independent Audit & Fixes Applied

| ID | Severity | Defect Observed | Root Cause | Fix Applied |
| :--- | :--- | :--- | :--- | :--- |
| **D-01** | **Critical** | `scripts/start-dev.ps1`, `scripts/run-tests.ps1`, and `scripts/reset-db.ps1` failed in Windows PowerShell 5.1 with `ParserError: TerminatorExpectedAtEndOfString` / `AmpersandNotAllowed` (exit code `1`). | Scripts contained non-ASCII UTF-8 em-dash (`—`) characters inside double-quoted strings without a UTF-8 BOM; Windows PowerShell 5.1 decoded UTF-8 bytes as Windows-1252 (`\x94` = smart quote `”`), breaking string parsing. | Replaced all non-ASCII characters in `scripts/*.ps1` with pure ASCII (`-`) and verified syntax via `[System.Management.Automation.Language.Parser]::ParseFile(...)`. |
| **D-02** | **High** | `git status` showed `scripts/start-dev.ps1`, `scripts/run-tests.ps1`, and `scripts/reset-db.ps1` modified immediately after commit `b4dc0a0`, with CRLF/BOM drift warnings. | Absence of `.gitattributes` combined with `core.autocrlf=true` and BOM mismatch between working tree and Git index. | Added `.gitattributes` (`* text=auto eol=lf`, `*.ps1 text eol=crlf`, `*.bat text eol=crlf`, `*.cmd text eol=crlf`) and re-saved scripts cleanly. |
| **D-03** | **Medium** | `git check-ignore -v` showed `backend/test.db-wal`, `backend/test.db-shm`, and `backend/test.sqlite3-journal` were NOT ignored by `.gitignore`. | `.gitignore` only listed `*.db`, `*.sqlite`, `*.sqlite3`, omitting SQLite WAL/SHM/journal sidecar files. | Added `*.db-wal`, `*.db-shm`, `*.db-journal`, `*.sqlite-wal`, `*.sqlite-shm`, `*.sqlite-journal`, `*.sqlite3-wal`, `*.sqlite3-shm`, `*.sqlite3-journal` to `.gitignore` and updated `scripts/reset-db.ps1`. |
| **D-04** | **Medium** | Forbidden-file regex `(^|/)\.env($|\.[^e])|\.(db|sqlite|sqlite3)$` in `ci.yml` and `scripts/run-tests.ps1` failed to catch `.env.eval` (starts with `e`) and `*.db-wal` / `*.sqlite3-journal` files, and `run-tests.ps1` lacked `GEMINI.md` size check and `gateway/package.json` parity. | Overly narrow negative character class `[^e]` and missing checks. | Updated both `.github/workflows/ci.yml` and `scripts/run-tests.ps1` to reject any `.env` / `.env.*` except `.env.example`, reject all `*.db*` / `*.sqlite*` journal variants, verify `docs/reference/*`, and check `GEMINI.md` <= 24,000 bytes. |
| **D-05** | **Low** | `TEST_PLAN.md` instructed running `.\scripts\run-tests.ps1` directly, whereas Windows `ExecutionPolicy` is `Undefined` (effective `Restricted`) on this host. | Documentation mismatch between `README.md` and `TEST_PLAN.md`. | Updated `TEST_PLAN.md` to specify `powershell -ExecutionPolicy Bypass -File .\scripts\run-tests.ps1`. |

---

## 3. Commands Executed & Observed Results (Post-Fix)

1. **PowerShell AST Parse Check:**
   - Command: `[System.Management.Automation.Language.Parser]::ParseFile(...)` on `scripts\start-dev.ps1`, `scripts\run-tests.ps1`, `scripts\reset-db.ps1`
   - Result: Exit `0` — `[PASS] Parsed ... cleanly` for all 3 scripts.
2. **Environment Prerequisite Check:**
   - Command: `powershell -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1 -CheckOnly`
   - Result: Exit `0` — `Git: git version 2.56.0.windows.4`, `Python: Python 3.13.17`, `Node: v24.18.0`, `npm: 11.16.0`, `[OK] Environment check completed.`
3. **Repository Hygiene & Test Suite Check:**
   - Command: `powershell -ExecutionPolicy Bypass -File .\scripts\run-tests.ps1`
   - Result: Exit `0` — `[PASS]` on directories, governance files, `GEMINI.md` size (`3912 bytes`), zero tracked `.env`/SQLite files, and zero secret-like `VITE_*` vars in `.env.example`. Phase 1 (`backend`), Phase 2 (`gateway`), and Phase 3 (`frontend`) runtime suites cleanly reported `[SKIP]`.
4. **Database Reset Check (Phase 0 No-Op):**
   - Command: `powershell -ExecutionPolicy Bypass -File .\scripts\reset-db.ps1`
   - Result: Exit `0` — `[INFO] Phase 0 skeleton: backend/alembic.ini does not exist yet (scheduled for Phase 1).`
5. **Git Ignore Verification:**
   - Command: `git check-ignore -v .env .env.local .env.eval .env.example backend/test.db backend/test.db-wal backend/test.db-shm backend/test.sqlite3-journal data/test.txt`
   - Result: Exit `0` — all secret, `.db*`, `.sqlite3-journal`, and `data/` paths matched `.gitignore`; `.env.example` remained unignored.
6. **Workspace Rule Validation:**
   - Command: `(Get-Item .\GEMINI.md).Length` and `((Get-Content .\GEMINI.md -TotalCount 1) -eq "---")`
   - Result: `3912` bytes (`<= 24000`), starts with `---`: `False`.

---

## 4. Remaining Blockers (Before Phase 1 Implementation Freeze / Phase 2 Integration)

1. **Missing Official Hackathon Guidelines:** `docs/reference/` still contains no official Code Relay 5.0 Problem Statement 02 specification (`docs/reference/MISSING_REFERENCES.md`). Organizer-specific rubric/constraints remain unverified.
2. **TrueForge OpenAPI Schema Not Yet Captured:** TrueForge (`@truefoundry/trueforge`) has not been installed or booted in Phase 0; `docs/reference/trueforge-openapi.json` must be captured in Phase 1 before implementing `gateway/`.
3. **Local CI Execution Note:** `.github/workflows/ci.yml` was inspected manually and matched against local checks; GitHub Actions runner execution itself has not yet occurred locally (no `act` runner or remote push performed).
