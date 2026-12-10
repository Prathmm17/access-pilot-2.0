# Zero-Cost Hosting & Deployment Evaluation — AccessPilot AI 2.0

## 1. Root Cause of GitHub Pages Login Failure
The GitHub Pages deployment (`https://prathmm17.github.io/access-pilot-2.0/`) currently serves only the static Vite frontend (`frontend/dist`), built with default fallback URLs in `frontend/src/lib/api.ts`:
- `VITE_API_BASE_URL` → `http://127.0.0.1:8000`
- `VITE_GATEWAY_BASE_URL` → `http://127.0.0.1:8080`

No other `localhost` or `127.0.0.1` URLs are hardcoded in frontend application code. Additionally, `backend/app/core/config.py` and `gateway/src/config.ts` enforce strict `CORS_ORIGINS=http://127.0.0.1:5173,http://localhost:5173` by default, so requests from `https://prathmm17.github.io` are intentionally rejected unless configured.

---

## 2. Measured Runtime Footprint (Observed on Running Stack)
AccessPilot AI 2.0 runs **6 cooperating backend processes** plus optional persistent database storage:
1. **FastAPI Backend (`:8000`)** — `~90.6 MB` RSS, SQLite DB (`~938 KB` + WAL) or external PostgreSQL
2. **TrueForge Runtime (`@truefoundry/trueforge@0.188.0`, `:8790`)** — `~245 MB` RSS + SQLite (`SQLITE_PATH`)
3. **AccessPilot Gateway (`:8080`)** — `~98–117 MB` RSS (Express SSE proxy + TrueForge SDK)
4. **3 Nexora Domain MCP Servers (`:8793–8795`)** — `~34–44 MB` RSS each (`~120 MB` combined)

- **Minimum RAM required (production stack without Vite dev server):** `~600–750 MB` steady-state (`~900 MB` peak during migrations/npm/startup).
- **Security constraint:** TrueForge (`:8790`) and MCP servers (`:8793–8795`) MUST remain strictly bound to private loopback/container network (`127.0.0.1`) and never exposed publicly.

---

## 3. Free-Tier Hosting Provider Evaluation (Zero Paid Billing)

| Provider | Free Compute / RAM | Persistence | Multi-Process / SSE | Verdict |
| --- | --- | --- | --- | --- |
| **Hugging Face Spaces (Docker, CPU Basic)** + **Neon Free PostgreSQL** | **2 vCPU / 16 GB RAM**, `$0`, no credit card | **Neon Free Postgres (`0.5 GB` persistent)** for FastAPI DB; TrueForge SQLite container-local (resets on 48h sleep/restart) | **Yes** — single container runs all 6 processes behind Nginx (`infra/all-in-one.Dockerfile`) with SSE buffering disabled | **RECOMMENDED ($0, no laptop needed)** |
| **Render Free Web Service** | 0.1 vCPU / **512 MB RAM** | Ephemeral disk; free Postgres expires after 30 days | Exceeds 512 MB RAM (OOM risk); sleeps after 15 min idle breaking SSE streams | **NOT FEASIBLE** |
| **Railway / Fly.io** | Trial credits / card required for volumes & multi-machine | Trial-limited | Free always-on tier retired | **NOT FEASIBLE at $0** |
| **Vercel / Netlify** | Serverless functions only | None | Cannot host TrueForge runtime, 3 Streamable-HTTP MCPs, or persistent SSE | **NOT FEASIBLE** |
| **Cloudflare Tunnel (`cloudflared`)** | Local laptop compute | Local SQLite (`backend/accesspilot_dev.db`, `trueforge.sqlite`) | **Yes** — HTTPS edge proxies `:8000` & `:8080` only | **Temporary fallback ONLY** (requires laptop running) |

---

## 4. Safe Local Preparation Applied
1. **GitHub Pages Build Env Wiring (`.github/workflows/deploy-pages.yml`):** Reads public `vars.VITE_API_BASE_URL` and `vars.VITE_GATEWAY_BASE_URL` during GitHub Pages build (no secrets in `VITE_*`).
2. **All-in-One Hardened Container (`infra/all-in-one.Dockerfile`, `infra/nginx.api.conf`, `infra/start-all-in-one.sh`):**
   - Exposes ONLY `/healthz`, `/api/v1/*`, `/api/gateway/healthz`, and `/api/gateway/{capabilities,sessions,approvals,guardian,radar}/*` on public Nginx port `7860` (`$PORT`).
   - Blocks `/api/gateway/bootstrap` externally (`403`) and binds TrueForge (`:8790`) + all 3 MCP servers (`:8793–8795`) strictly to `127.0.0.1`.
   - Restricts `CORS_ORIGINS=https://prathmm17.github.io`.
   - Enforces strong non-default `JWT_SECRET_KEY` and `INTERNAL_SERVICE_TOKEN` at startup and preserves `ENABLE_FAILURE_INJECTION=false`.
3. **Docker Compose Fix (`infra/docker-compose.yml`):** Corrected `ACCESSPILOT_BACKEND_URL` env var passed to Gateway.
