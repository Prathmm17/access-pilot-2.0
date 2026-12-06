# TrueForge Official Runtime Reference Notes (Phase 0)

**Verification Date:** 2026-12-06  
**Verification Method:** Web lookup against official public listings (`github.com/truefoundry/trueforge`, `npmjs.com`, `pypi.org`).  
**Note:** No local TrueForge server has been booted yet in Phase 0. Exact endpoint request/response schemas MUST be verified against a live TrueForge OpenAPI schema (`openapi.json`) before Phase 1/2 implementation.

## Verified Facts

1. **Project Identity:**
   - **TrueForge** (`https://github.com/truefoundry/trueforge`) is an open-source, MIT-licensed agent harness by TrueFoundry that manages the LLM agent execution loop, model routing, MCP tools, skills, sandboxing, human-in-the-loop approvals, context compaction, and session state.

2. **Verified Distribution Channels & Packages:**
   - **CLI / Server Runtime (npm):** `npx @truefoundry/trueforge`
   - **npm Packages:**
     - `@truefoundry/trueforge-core` (core execution engine / runtime library)
     - `@truefoundry/trueforge-sdk` (TypeScript/JavaScript client SDK generated from TrueForge OpenAPI schemas)
     - `@truefoundry/trueforge-ui` (themeable React UI SDK built on `assistant-ui` and Tailwind CSS)
   - **PyPI Note:** Searches on `pypi.org` confirmed that TrueFoundry publishes `truefoundry` / `truefoundry-sdk` on PyPI, whereas **TrueForge itself is a TypeScript/Node.js runtime** distributed via npm and Docker/GitHub. Any Python backend (`backend/` FastAPI) integrating with TrueForge MUST either communicate over TrueForge's verified HTTP API or bridge through `gateway/` using `@truefoundry/trueforge-sdk` (or verified OpenAPI-generated Python client), rather than assuming an unverified PyPI `trueforge-sdk` package.

3. **Verified Architectural Capabilities (High-Level):**
   - Persistent **sessions** and **turns** under `/api/*` (with OpenAPI spec served at `/api/openapi.json` and health check at `/healthz`, per public repo documentation).
   - **MCP tool integration** for external enterprise systems.
   - **Human-in-the-loop approvals** that pause tool execution until explicitly approved via API/UI.
   - **Sandbox & context engineering** built into the harness.

## Phase 1 Verification Checklist (Required Before Writing Gateway Code)

- [ ] Boot or inspect `@truefoundry/trueforge` (`npx @truefoundry/trueforge` or cloned `truefoundry/trueforge` release).
- [ ] Export `openapi.json` into `docs/reference/trueforge-openapi.json`.
- [ ] Inspect exact package exports and TypeScript types in `@truefoundry/trueforge-sdk` and `@truefoundry/trueforge-ui`.
- [ ] Record exact authentication headers, SSE/streaming event shapes, and HITL approval resume endpoints in `docs/verification/`.
