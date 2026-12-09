# AccessPilot AI 2.0 — Hackathon Submission Checklist (Code Relay 5.0, PS-02)

**Team:** CTRL FREAKS  
**Problem Statement:** 02 — Internal Helpdesk Agent  
**Last Verified:** 2026-12-09  

---

## 1. Track & Problem Statement Checklist

| Requirement | Status | Verification Evidence |
| :--- | :---: | :--- |
| Multi-step workflow (>= 5 steps across >= 2 tools/data sources) | **READY** | 4 workflows across `nexora-hr-mcp`, `nexora-it-access-mcp`, `nexora-ticketing-mcp`, and FastAPI System of Record ([ARCHITECTURE.md](../ARCHITECTURE.md)) |
| Official TrueForge Runtime (`@truefoundry/trueforge@0.188.0`) | **READY** | Standalone `:8790` + `@truefoundry/trueforge-sdk@0.188.0` Gateway (`:8080`) |
| Mandatory Capability 01: Native Tool Approval (`HITL`) | **READY** | Verified end-to-end with cryptographic bridge & replay/self-approval block ([TRUEFORGE_CAPABILITY_MAP.md](TRUEFORGE_CAPABILITY_MAP.md)) |
| 4+ Core TrueForge Capabilities Implemented | **READY** | Verified active: `#1 Tool Approval`, `#2 Sub-Agents`, `#4 Context Engineering`, `#5 MCP Tools` (+ `6 SKILL.md` authored/validated); `#3 Zep Memory` & `#6 Daytona Sandbox` implemented & documented `BLOCKED` offline |
| Safe Failure Recovery & Actionable Final Report | **READY** | Fault-injection fail-closed + Time Machine rollback + Proof-of-Work (`POW-*`) + Audit/Eval exports |
| Synthetic Data Only & Zero Secret Leaks | **READY** | `100` synthetic Nexora employees; [secret-scan.ps1](../scripts/secret-scan.ps1) `0` issues across `32` git-tracked + `200` source + `21` bundle files |
| Pinned Dependencies & Reproducible Windows Setup | **READY** | `7/7` `package-lock.json` + [backend/requirements.txt](../backend/requirements.txt) + [scripts/](../scripts/) |
| Production Frontend Build & Verified UI Screenshots | **READY** | `npm.cmd --prefix frontend run build` (`419.42 kB`), 16 Playwright screenshots in [screenshots/phase-07/](verification/screenshots/phase-07/) |
| Evaluation Evidence & Phase Verification Reports | **READY** | [docs/verification/phase-08.md](verification/phase-08.md) & [evaluation/results/](../evaluation/results/audit_summary.md) (`206/211` full benchmark with live `gemini-3-1-flash-lite`, `4/4` live Playwright E2E, `2/2` Gateway HITL, `45/45` pytest, `CONDITIONAL GO`) |

---

## 2. Unstop Submission Deliverables Status (User Action Required Before Submit)

| Deliverable | Local Status | Action Needed Before Portal Upload |
| :--- | :--- | :--- |
| **GitHub Repository** | Clean `.gitignore`, secret-scanned, locally committed (see [FINAL_RELEASE_AUDIT.md](FINAL_RELEASE_AUDIT.md)) | Review commit history and approve `git push` to your remote GitHub repository when ready |
| **Pitch Deck PDF** (`<= 10 slides`, `<= 10 MB`) | All slide copy & verified metrics drafted in [HACKATHON_SUBMISSION_CONTENT.md](HACKATHON_SUBMISSION_CONTENT.md) | Place official Pitch Deck template in `docs/reference/` (see [MISSING_REFERENCES.md](reference/MISSING_REFERENCES.md)), format slides, and export PDF |
| **Agent Card PDF** (`AgentCard_CTRL_FREAKS.pdf`, 1 page) | All required fields drafted in [HACKATHON_SUBMISSION_CONTENT.md](HACKATHON_SUBMISSION_CONTENT.md) | Place official Agent Card template in `docs/reference/`, populate fields consistently, and export 1-page PDF |
| **Demonstration Video** (`<= 3 min`) | Verified live walkthrough & narration prepared in [DEMO_SCRIPT.md](DEMO_SCRIPT.md) | Record MP4 (`<= 3:00`) against the running live UI (`http://127.0.0.1:5173`) following [DEMO_SCRIPT.md](DEMO_SCRIPT.md) |

> [!IMPORTANT]
> **Pre-Submission Hold:** Do NOT publish the repository or submit to Unstop until you have approved `git push`, formatted the Pitch Deck & Agent Card using official Code Relay 5.0 templates from [HACKATHON_SUBMISSION_CONTENT.md](HACKATHON_SUBMISSION_CONTENT.md), and recorded the `<= 3:00` demo video.
