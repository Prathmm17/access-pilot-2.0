# Deployment Guide & Hosting Architecture — AccessPilot AI 2.0

---

## 1. Local Standalone Architecture (Recommended for Code Relay 5.0 Evaluation)

By design, standalone TrueForge (`@truefoundry/trueforge@0.188.0`) runs locally bound **strictly to `127.0.0.1:8790`** (`HOST=127.0.0.1`) with local SQLite (`./data/trueforge.sqlite`) and `OUTBOUND_URL_ALLOWED_HOSTS=["127.0.0.1","localhost"]`.

- **Never bind standalone TrueForge to `0.0.0.0` or expose port `8790` publicly**, because standalone mode uses the default non-OIDC `trueforge-default` admin context.
- Only **Frontend (`127.0.0.1:5173`)**, **Gateway (`127.0.0.1:8080`)**, and **Backend (`127.0.0.1:8000`)** interact in local workflows, with all secret keys (`GEMINI_API_KEY`, `JWT_SECRET_KEY`, `INTERNAL_SERVICE_TOKEN`, `ZEP_API_KEY`, `DAYTONA_API_KEY`) strictly held server-side in `.env`.

---

## 2. Shared / Internet-Facing Production Architecture

For shared staging or enterprise production deployment, replace standalone single-node TrueForge and local SQLite with **officially supported hosted TrueForge configuration**:

1. **Hosted TrueForge Control Plane:**
   - Deploy **TrueFoundry / hosted TrueForge** with OIDC/SSO authentication enabled (`TRUEFORGE_TOKEN` / federated OIDC service credentials stored in a secret manager — never `.env` in Git).
   - Enable persistent **PostgreSQL** & **Redis** backing stores (`DATABASE_URL` and TrueForge store) instead of local single-writer SQLite files.
2. **Private VPC / Network Segmentation:**
   - Expose **only** the HTTPS reverse proxy (TLS termination -> Static Frontend CDN/`nginx` + AccessPilot Gateway `:8080` + authenticated Backend `:8000`) to end users.
   - Keep **MCP servers (`8792–8795`)** and **TrueForge runtime (`8790`)** exclusively on a private VPC subnet / internal Docker network with security-group rules rejecting direct public ingress.
   - Lock `CORS_ORIGINS` on Backend & Gateway to exact production UI origin(s) (`https://accesspilot.example.com`).
3. **Optional Provider Hosting Prerequisites:**
   - **Native Memory (`zep`):** Provision hosted Zep (`ZEP_API_KEY`, `ZEP_SERVER_URL`) so cross-session sanitized memory works cleanly.
   - **Native Sandbox & Skills:** Run on Linux containers (`LocalSandboxProvider` requires macOS/Linux) or attach **Daytona** (`DAYTONA_API_KEY`) plus an HTTPS Git URL (`ACCESSPILOT_SKILLS_GIT_URL`) for `skills/*/SKILL.md` mounting.

---

## 3. Documented Free-Tier Hosting Limitations (Why Local Reproducible Demo Is Prioritized)

Free cloud PaaS tiers (e.g., Render free, Vercel Hobby, Railway trial) cannot host the complete AccessPilot AI 2.0 6-process architecture reliably without cutting security corners or fabricating behavior:
1. **Multi-Service Topology:** Full execution requires Backend (`8000`), 3–4 Streamable-HTTP MCP servers (`8792–8795`), TrueForge runtime (`8790`), Gateway (`8080`), and Frontend (`5173`). Free single-container tiers sleep/throttle or disallow multi-port loopback MCP routing.
2. **Persistent SQLite vs Ephemeral Container Disks:** Free PaaS containers wipe local ephemeral SQLite files (`accesspilot_dev.db`, `trueforge.sqlite`) on restart/redeploy, breaking approval persistence & Time Machine journals unless paid managed PostgreSQL is attached.
3. **Security Rule (`GEMINI.md` & Track Guidelines):** We will **never** deploy an unauthenticated TrueForge dashboard publicly or fake a hosted URL backed by static mock responses. Instead, `infra/docker-compose.yml` + `infra/*.Dockerfile` + `scripts/*.ps1` deliver deterministic, single-machine reproducibility.
4. **LLM Quota Constraint:** Free-tier Google Gemini keys impose a `~15 RPM` burst cap and `500 RPD` daily limit (`gemini-3.5-flash-lite` / `gemini-flash-lite-latest`). Production workloads must use a billed API tier or hosted private endpoint.
