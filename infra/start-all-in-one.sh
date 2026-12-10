#!/usr/bin/env bash
set -euo pipefail

export PORT="${PORT:-7860}"
export BACKEND_HOST="127.0.0.1"
export BACKEND_PORT="8000"
export GATEWAY_HOST="127.0.0.1"
export GATEWAY_PORT="8080"
export HOST="127.0.0.1"
export TRUEFORGE_BASE_URL="http://127.0.0.1:8790"
export ACCESSPILOT_BACKEND_URL="http://127.0.0.1:8000"
export OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1","localhost"]'
export SQLITE_PATH="${SQLITE_PATH:-/tmp/accesspilot-data/trueforge.sqlite}"
export DATABASE_URL="${DATABASE_URL:-sqlite:////tmp/accesspilot-data/accesspilot_dev.db}"
export APP_ENV="${APP_ENV:-development}"
export ENABLE_FAILURE_INJECTION="${ENABLE_FAILURE_INJECTION:-false}"
export CORS_ORIGINS="${CORS_ORIGINS:-https://prathmm17.github.io}"

mkdir -p /tmp/accesspilot-data

if [[ -z "${JWT_SECRET_KEY:-}" || "${JWT_SECRET_KEY}" == *"dev-only"* || "${JWT_SECRET_KEY}" == *"replace-with"* ]]; then
  echo "[ERROR] Refusing to start: set a strong 32+ character JWT_SECRET_KEY." >&2
  exit 1
fi
if [[ -z "${INTERNAL_SERVICE_TOKEN:-}" || "${INTERNAL_SERVICE_TOKEN}" == *"dev-only"* || "${INTERNAL_SERVICE_TOKEN}" == *"replace-with"* ]]; then
  echo "[ERROR] Refusing to start: set a strong 16+ character INTERNAL_SERVICE_TOKEN." >&2
  exit 1
fi

echo "=== Running Alembic migrations ==="
PYTHONPATH=/app/backend alembic -c /app/backend/alembic.ini upgrade head

echo "=== Checking synthetic enterprise seed ==="
PYTHONPATH=/app/backend python - <<'PY'
from sqlalchemy import func, select
from app.db.seed import seed_nexora_data
from app.db.session import get_session_factory
from app.models.employees import Employee

factory = get_session_factory()
with factory() as db:
    count = db.scalar(select(func.count()).select_from(Employee)) or 0
    if count == 0:
        summary = seed_nexora_data(db)
        print("Seeded synthetic enterprise database:", summary)
    else:
        print(f"Existing enterprise database preserved ({count} employees).")
PY

echo "=== Starting FastAPI Backend (127.0.0.1:8000) ==="
PYTHONPATH=/app/backend uvicorn app.main:app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!

echo "=== Starting Nexora MCP Servers (127.0.0.1:8793-8795) ==="
npm --prefix /app/mcp-servers/nexora-hr-mcp run start &
HR_MCP_PID=$!
npm --prefix /app/mcp-servers/nexora-it-access-mcp run start &
IT_MCP_PID=$!
npm --prefix /app/mcp-servers/nexora-ticketing-mcp run start &
TKT_MCP_PID=$!

echo "=== Starting Private TrueForge Runtime (127.0.0.1:8790) ==="
(
  cd /app/infra/trueforge
  PORT=8790 HOST=127.0.0.1 SQLITE_PATH="${SQLITE_PATH}" exec node node_modules/@truefoundry/trueforge/dist/cli.js
) &
TRUEFORGE_PID=$!

echo "=== Starting AccessPilot Gateway (127.0.0.1:8080) ==="
(
  cd /app/gateway
  exec node dist/server.js
) &
GATEWAY_PID=$!

cleanup() {
  kill "${GATEWAY_PID}" "${TRUEFORGE_PID}" "${TKT_MCP_PID}" "${IT_MCP_PID}" "${HR_MCP_PID}" "${BACKEND_PID}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for i in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:8000/healthz >/dev/null 2>&1 && curl -fsS http://127.0.0.1:8790/ >/dev/null 2>&1 && curl -fsS http://127.0.0.1:8080/healthz >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "=== Bootstrapping TrueForge Models, Agents & Private MCP Servers ==="
curl -fsS -X POST http://127.0.0.1:8080/api/gateway/bootstrap || echo "[WARN] Gateway bootstrap returned non-200; inspect GEMINI_API_KEY and TrueForge logs."

envsubst '${PORT}' < /app/infra/nginx.api.conf > /tmp/nginx.rendered.conf
echo "=== Starting Nginx HTTPS Edge Proxy on 0.0.0.0:${PORT} (Backend + Gateway ONLY) ==="
exec nginx -c /tmp/nginx.rendered.conf -g 'daemon off;'
