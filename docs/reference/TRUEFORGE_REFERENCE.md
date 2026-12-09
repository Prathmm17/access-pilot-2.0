# TrueForge Official Runtime Reference Notes

**Verification Date:** 2026-12-06  
**Verification Method:** Official `https://trueforge.dev/llms.txt`, `https://trueforge.dev/quickstart.md`, `https://trueforge.dev/api/quickstart.md`, `https://trueforge.dev/openapi.json`, and installed `@truefoundry/trueforge@0.188.0` / `@truefoundry/trueforge-sdk@0.188.0` package verification.

## Verified Facts

1. **Pinned Versions (Phase 1):**
   - `@truefoundry/trueforge`: `0.188.0` (`infra/trueforge/package.json`)
   - `@truefoundry/trueforge-sdk`: `0.188.0` (`gateway/package.json`)
   - `@truefoundry/trueforge-core`: `0.188.0`
   - `@truefoundry/trueforge-ui`: `0.188.0`
   - Python client SDK: `trueforge-sdk` (`from trueforge_sdk import TrueForge`, documented at `https://trueforge.dev/api/quickstart.md`)

2. **Localhost Runtime Behavior (`@truefoundry/trueforge@0.188.0`):**
   - Default port: `8790` (`HOST=127.0.0.1`, `PORT=8790`, `SQLITE_PATH=./data/trueforge.sqlite`).
   - Standalone mode defaults to no-login local admin (`GET /api/v1/auth/me` returns `type: "default"`, `subject.id: "trueforge-default"`, `roles: ["admin"]`).
   - Built-in SSRF protection (`NETWORK_POLICY_ENABLED=true`) blocks `127.0.0.1` / `localhost` outbound MCP/model URLs unless `OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'` is explicitly configured.

3. **Captured OpenAPI Schema:**
   - Saved in [trueforge-openapi.json](trueforge-openapi.json) (`407,120` bytes from `https://trueforge.dev/openapi.json`).
   - Verified integration contracts are documented in [docs/TRUEFORGE_INTEGRATION.md](../TRUEFORGE_INTEGRATION.md).
