# AccessPilot AI 2.0

**Autonomous Enterprise IT & HR Internal Helpdesk Agent**  
Built by **Team CTRL FREAKS** for **Code Relay 5.0** at **IIT Bhubaneswar** (*Problem Statement 02: Internal Helpdesk Agent*).

> [!NOTE]
> **Phase 0 Baseline:** This repository currently contains the Phase 0 architecture, governance rules, documentation, CI skeleton, and Windows helper scripts. Application dependencies and UI/runtime implementations begin in Phase 1.

---

## Overview

AccessPilot AI 2.0 is an enterprise IT and HR helpdesk platform that combines:

1. **Official TrueForge Agent Runtime** (`truefoundry/trueforge`) for autonomous multi-turn reasoning, MCP tool orchestration, context management, session persistence, and human-in-the-loop (HITL) approval checkpoints.
2. **Backend Enforcement & System of Record (`backend/`)** built with **FastAPI, SQLAlchemy, SQLite, and Alembic** that enforces RBAC, policy rules, approval workflows, audit logging, and synthetic enterprise IT/HR records independently of the LLM.
3. **Enterprise MCP Servers (`mcp-servers/`)** exposing controlled IT (tickets, access requests, password/MFA reset workflows, software catalog) and HR (policy RAG/lookup, leave balances, onboarding requests) tools.
4. **Modern Helpdesk & Operator UI (`frontend/`)** built with **React, TypeScript, Vite, and Tailwind CSS**.

Google Antigravity is used strictly as the development environment—not as the production agent runtime.

---

## Monorepo Structure

```text
AccessPilot-AI/
├── frontend/          # React + TypeScript + Vite + Tailwind CSS helpdesk UI
├── backend/           # FastAPI + SQLAlchemy + SQLite + Alembic system-of-record & policy API
├── gateway/           # Official TrueForge runtime integration & API/SDK adapter
├── mcp-servers/       # Enterprise IT and HR MCP tool servers
├── agent-config/      # TrueForge agent definitions, system prompts, and tool policies
├── skills/            # Domain-specific IT & HR helpdesk skill playbooks
├── tests/             # Cross-service integration, security, and E2E tests
├── evaluation/        # Synthetic golden dataset & safety/accuracy evaluation harness
├── scripts/           # Reproducible Windows startup, test, and reset scripts
├── docs/              # Architecture decisions, guides, and design notes
│   ├── reference/     # Hackathon specs (see MISSING_REFERENCES.md) & TrueForge SDK docs
│   └── verification/  # Phase-by-phase verification logs and checklists
├── infra/             # Docker, environment orchestration, and deployment templates
├── GEMINI.md          # Persistent Antigravity workspace engineering rules
├── PROJECT_SPEC.md    # Functional & non-functional product specification
├── ARCHITECTURE.md    # System architecture, data flows, and runtime boundaries
├── SECURITY.md        # Threat model, RBAC, HITL approvals, and secret hygiene
├── DEVELOPMENT_ROADMAP.md # Phased implementation plan
├── TEST_PLAN.md       # Testing and evaluation strategy
├── PROJECT_STATUS.md  # Current phase status tracker
└── CHANGELOG.md       # Phase and release changelog
```

---

## Key Documentation

- [Project Specification](PROJECT_SPEC.md)
- [Architecture](ARCHITECTURE.md)
- [Development Roadmap](DEVELOPMENT_ROADMAP.md)
- [Security Architecture](SECURITY.md)
- [Test Plan](TEST_PLAN.md)
- [Project Status](PROJECT_STATUS.md)
- [Changelog](CHANGELOG.md)
- [Workspace Rules](GEMINI.md)
- [Missing References Record](docs/reference/MISSING_REFERENCES.md)
- [TrueForge Reference Notes](docs/reference/TRUEFORGE_REFERENCE.md)

---

## Windows Quick Commands (Phase 0)

> Run from the repository root in PowerShell.

```powershell
# Inspect repository & environment prerequisites
powershell -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1 -CheckOnly

# Run repository checks (Phase 0 baseline checks; expands in Phase 1+)
powershell -ExecutionPolicy Bypass -File .\scripts\run-tests.ps1

# Reset local synthetic SQLite database (active once backend Alembic migrations exist in Phase 1)
powershell -ExecutionPolicy Bypass -File .\scripts\reset-db.ps1
```

---

## Engineering Principles

- **No fabricated claims:** Endpoints, schemas, logs, test results, and metrics are strictly grounded in verified code and tool outputs.
- **Official runtime:** Powered by TrueForge (`@truefoundry/trueforge`, `@truefoundry/trueforge-sdk`, `@truefoundry/trueforge-ui`).
- **Defense in depth:** Backend enforces auth and RBAC independently of LLM prompts; sensitive mutations require HITL approval.
- **Synthetic data only:** All employee, ticket, and HR policy records are anonymized/synthetic.
