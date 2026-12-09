# `infra/` — Deployment & Runtime Packaging

- [trueforge/](trueforge/package.json): Pinned official `@truefoundry/trueforge@0.188.0` runtime install (localhost-bound `127.0.0.1:8790` in standalone development).
- [DEPLOYMENT.md](DEPLOYMENT.md): Architecture guidance for localhost standalone vs. hosted OIDC TrueForge deployments, security rules, and documented free-tier cloud hosting constraints.
- [docker-compose.yml](docker-compose.yml): Reference container topology isolating Postgres, Backend (`:8000`), private TrueForge runtime, Gateway (`:8080`), and Nginx Frontend (`:5173`) behind `internal_mesh` + `127.0.0.1` port bindings.
- [backend.Dockerfile](backend.Dockerfile), [gateway.Dockerfile](gateway.Dockerfile), [frontend.Dockerfile](frontend.Dockerfile): Multi-stage / slim production container images.
