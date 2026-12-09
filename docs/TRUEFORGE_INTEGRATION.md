# TrueForge Integration Reference — AccessPilot AI 2.0 (Phase 1)

**Pinned Runtime & SDK Versions:**
- `@truefoundry/trueforge`: `0.188.0` ([infra/trueforge/package.json](../infra/trueforge/package.json))
- `@truefoundry/trueforge-sdk`: `0.188.0` ([gateway/package.json](../gateway/package.json))
- `@modelcontextprotocol/sdk`: `1.32.2` ([mcp-servers/healthcheck-mcp/package.json](../mcp-servers/healthcheck-mcp/package.json))
- Captured OpenAPI Schema: [docs/reference/trueforge-openapi.json](reference/trueforge-openapi.json) (`407,120` bytes from `https://trueforge.dev/openapi.json`)

**Official Sources Verified:**
- Repository: `https://github.com/truefoundry/trueforge`
- Quickstart: `https://trueforge.dev/quickstart` (`quickstart.md`)
- Documentation Index: `https://trueforge.dev/llms.txt`
- Turn Lifecycle (`0.185.0+`): `https://trueforge.dev/announcements/turn-lifecycle-0-185-0.md`

---

## 1. Localhost Runtime Configuration

TrueForge `0.188.0` runs locally in standalone mode (SQLite, no Redis/Postgres required) on Node.js `>= 22.14.0`:

| Variable | Default / Value | Purpose |
| :--- | :--- | :--- |
| `HOST` | `127.0.0.1` | Binds HTTP server to IPv4 localhost only. |
| `PORT` | `8790` | TrueForge HTTP API and bundled UI port (`http://127.0.0.1:8790`). |
| `SQLITE_PATH` | `./data/trueforge.sqlite` | Local SQLite storage path (gitignored). |
| `OUTBOUND_URL_ALLOWED_HOSTS` | `["127.0.0.1","localhost"]` | Required JSON array allowlist so TrueForge's SSRF guard (`NETWORK_POLICY_ENABLED=true`) permits connections to localhost MCP servers (`127.0.0.1:8792`) and optional local LLM endpoints. |
| `TRUEFORGE_BASE_URL` | `http://127.0.0.1:8790` | Server-side gateway target URL (never exposed to `frontend/`). |

**Observed Auth Check (`GET /api/v1/auth/me` in standalone mode):**
```json
{
  "data": {
    "type": "default",
    "tenant_id": "default",
    "subject": {
      "id": "trueforge-default",
      "type": "user",
      "display_name": "trueforge-default"
    },
    "roles": ["admin"]
  }
}
```

---

## 2. Verified TrueForge HTTP & SDK Contracts (`0.188.0`)

All gateway integration in [gateway/src/trueforgeClient.ts](../gateway/src/trueforgeClient.ts) and [gateway/src/server.ts](../gateway/src/server.ts) uses `@truefoundry/trueforge-sdk@0.188.0`:

### 2.1 Model Providers (`PUT /api/v1/settings/model-providers`)
- **SDK:** `client.settings.modelProviders.createOrUpdate({ manifest })`
- **Catalog Check:** `GET /api/v1/catalogs/model-providers` (`google-gemini` models verified in `0.188.0`, including `gemini-flash-lite-latest`, `gemini-flash-latest`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`, `gemma-4-26b-a4b-it`).
- **Google Gemini Manifest:**
  ```json
  {
    "manifest": {
      "type": "google-gemini",
      "auth": { "apiKey": "<GEMINI_API_KEY>" },
      "models": [
        {
          "modelId": "gemini-flash-lite-latest",
          "name": "gemini-flash-lite-latest",
          "properties": { "contextLength": 1048576, "maxOutputTokens": 65536 }
        }
      ]
    }
  }
  ```
- **Local / OpenAI-Compatible Provider (`type: "custom"`):**
  ```json
  {
    "manifest": {
      "type": "custom",
      "name": "local-ollama",
      "baseUrl": "http://127.0.0.1:11434/v1",
      "models": [
        {
          "modelId": "<model-id>",
          "name": "local-model",
          "properties": { "contextLength": 32768, "maxOutputTokens": 4096 }
        }
      ]
    }
  }
  ```

### 2.2 MCP Servers & Tool Discovery
- **Register / Upsert (`PUT /api/v1/settings/mcp-servers`):** `client.settings.mcpServers.createOrUpdate({ manifest: { type: "remote", name: "accesspilot-healthcheck", url: "http://127.0.0.1:8792/mcp", description: "..." } })`
- **Discover Tools (`GET /api/v1/mcp-servers/{name}/tools`):** `client.mcpServers.listTools("accesspilot-healthcheck")`
- **Verified Observed Tool Discovery Payload:**
  ```json
  {
    "data": [
      {
        "name": "health_check",
        "title": "AccessPilot Health Check",
        "description": "Read-only health check returning synthetic helpdesk subsystem status and server timestamp.",
        "annotations": {
          "readOnlyHint": true,
          "destructiveHint": false,
          "idempotentHint": true,
          "openWorldHint": false
        },
        "preload": true
      }
    ]
  }
  ```

### 2.3 Agents (`POST /api/v1/agents`, `PUT /api/v1/agents/{agent_id}`, `GET /api/v1/agents`)
- **SDK:** `client.agents.list()`, `client.agents.create({ name, description, manifest })`, `client.agents.update(id, { description, manifest })`
- **Declarative Config:** [agent-config/accesspilot-agent.json](../agent-config/accesspilot-agent.json) (`name: "accesspilot-helpdesk"`).
- **Resource Name Constraint:** `^[a-z][a-z0-9-]{0,62}[a-z0-9]$` (lowercase letters, digits, hyphens only).

### 2.4 Sessions, Turns, Streaming, History, Cancellation & Approvals
| Operation | TrueForge Endpoint | SDK Method | Gateway Route |
| :--- | :--- | :--- | :--- |
| Create session | `POST /api/v1/sessions` | `client.sessions.create({ agent: { name }, metadata })` | `POST /api/gateway/sessions` |
| List sessions | `GET /api/v1/sessions` | `client.sessions.list()` | `GET /api/gateway/sessions` |
| Get session | `GET /api/v1/sessions/{id}` | `client.sessions.get(id)` | `GET /api/gateway/sessions/:sessionId` |
| List turns | `GET /api/v1/sessions/{id}/turns` | `client.sessions.listTurns(id)` | `GET /api/gateway/sessions/:sessionId/turns` |
| List session events | `GET /api/v1/sessions/{id}/events` | `client.sessions.listEvents(id)` | `GET /api/gateway/sessions/:sessionId/events` |
| List turn events | `GET /api/v1/sessions/{id}/turns/{tid}/events` | `client.sessions.listTurnEvents(id, tid, { order: 'asc' })` | `GET /api/gateway/sessions/:sessionId/turns/:turnId/events` |
| Stream turn (SSE) | `POST /api/v1/sessions/{id}/turns` (`stream: true`) | `client.sessions.createTurnStream(id, { input })` | `POST /api/gateway/sessions/:sessionId/turns/stream` |
| Non-streaming turn | `POST /api/v1/sessions/{id}/turns` (`stream: false`) | `client.sessions.createTurn(id, { input })` | `POST /api/gateway/sessions/:sessionId/turns` |
| Resume / subscribe | `GET /api/v1/sessions/{id}/turns/{tid}/subscribe` | `client.sessions.subscribeToTurn(id, tid, { fromEventId / afterEventId })` | `GET /api/gateway/sessions/:sessionId/turns/:turnId/subscribe` |
| Submit pause response / approval | `POST /api/v1/sessions/{id}/turns/{tid}/events` | `client.sessions.createTurnEvents(id, tid, { events })` | `POST /api/gateway/sessions/:sessionId/turns/:turnId/events` |
| Cancel running/paused turn | `POST /api/v1/sessions/{id}/cancel` | `client.sessions.cancel(id)` | `POST /api/gateway/sessions/:sessionId/cancel` |

### 2.5 Streaming & Pause/Approval Event Lifecycle (`0.185.0+`)
- A streaming turn begins with `turn.created` (`turnId`), emits `mcp.initialize`, `model.message` + `model.message.delta` chunks (merged via `isEventDelta` / `mergeEventDelta`), `tool.response`, and ends with `turn.done` (`state.status`: `done` | `cancelled` | `error`).
- When a gated tool triggers human approval, TrueForge emits `tool.approval_required` (`toolCalls: [{ id, sourceEventId }]`) followed by `turn.update` (`state.status: "paused"`).
- To resume a paused turn: open `GET /api/gateway/sessions/:sessionId/turns/:turnId/subscribe?afterEventId=<lastEventId>`, then send `POST /api/gateway/sessions/:sessionId/turns/:turnId/events` with `{ "events": [{ "type": "user.tool_approval", "threadId": "...", "toolCallId": "...", "decision": "allow" }] }`.

---

## 3. Security Boundary

- `GEMINI_API_KEY`, `TRUEFORGE_TOKEN`, `TRUEFORGE_BASE_URL`, `ZEP_API_KEY`, `DAYTONA_API_KEY`, and `LOCAL_LLM_API_KEY` remain strictly server-side in `.env`, TrueForge's SQLite store, and `gateway/`.
- `frontend/` receives only public non-secret configuration (`VITE_API_BASE_URL`, `VITE_GATEWAY_BASE_URL`) and communicates through `backend/` and `gateway/`.

---

## 4. MCP Registration, Custom Skills & Optional Provider Setup (Phase 9 Reference)

### 4.1 Automated Registration via Gateway Bootstrap
Start Backend (`:8000`), domain MCPs (`nexora-hr-mcp` `:8793`, `nexora-it-access-mcp` `:8794`, `nexora-ticketing-mcp` `:8795`), TrueForge (`:8790`), and Gateway (`:8080`), then run:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-trueforge.ps1
```
[bootstrap-trueforge.ps1](../scripts/bootstrap-trueforge.ps1) calls `POST /api/gateway/bootstrap` ([trueforgeClient.ts](../gateway/src/trueforgeClient.ts)) to idempotently register:
- All 3 domain Streamable-HTTP MCP servers (`29` total tools, `7` preloaded, `22` deferred via `preload: false`).
- Orchestrator (`accesspilot-helpdesk`) and 4 restricted specialist sub-agents (`identity`, `guardian`, `resolution`, `incident`).
- Configured Model Provider (`google-gemini` when `GEMINI_API_KEY` is set, or `local-ollama` OpenAI-compatible `custom` provider when `LOCAL_LLM_BASE_URL` is set).

### 4.2 Custom Skills (`skills/*/SKILL.md`) Setup
1. Domain playbooks live in `skills/{access-governance,employee-onboarding,incident-triage,leave-management,safe-recovery,verified-reporting}/SKILL.md`.
2. Verify YAML frontmatter and MCP tool contract alignment locally:
   ```powershell
   python -m pytest backend/tests/test_phase6_capabilities.py -k skills
   # Or call GET /api/v1/modules/capabilities/skills-validate
   ```
3. To register and mount Skills in hosted/sandboxed TrueForge, set `ACCESSPILOT_SKILLS_GIT_URL=<https-git-repo-url>` alongside an active sandbox provider (`DAYTONA_API_KEY` or Linux/macOS host) before bootstrapping. On Windows standalone without Daytona, `ensureSkillsRegistration` records `BLOCKED_NO_SANDBOX` honestly without failing agent bootstrap.

### 4.3 Memory (`zep`) & Sandbox (`daytona`) Provider Setup
- **Native Memory (`zep`):** Set `ZEP_API_KEY` (and optional `ZEP_SERVER_URL`) in server-side `.env`. [memory_hygiene.py](../backend/app/core/memory_hygiene.py) strips secrets/payroll/approval-proofs and enforces cross-user isolation before writes and live `PolicyDocument` revalidation after recall.
- **Native Sandbox (`daytona`):** TrueForge `0.188.0` `LocalSandboxProvider` supports macOS/Linux only. On Windows or container deployments needing TrueForge Sandbox execution, set `DAYTONA_API_KEY` (and optional `DAYTONA_EXEC_TIMEOUT_MS=60000`) in `.env`. [sandbox_validator.py](../backend/app/core/sandbox_validator.py) validates all sandbox outputs against live DB rows before actioning.
