FROM node:24-slim AS node_runtime

FROM python:3.13-slim

WORKDIR /app

COPY --from=node_runtime /usr/local/bin /usr/local/bin
COPY --from=node_runtime /usr/local/lib/node_modules /usr/local/lib/node_modules

RUN apt-get update && apt-get install -y --no-install-recommends \
    nginx-light \
    gettext-base \
    curl \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Backend Python dependencies (+ psycopg[binary] for persistent external Postgres such as Neon/Supabase)
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt "psycopg[binary]>=3.2,<4.0"

# Gateway dependencies & build
COPY gateway/package.json gateway/package-lock.json /app/gateway/
RUN npm --prefix /app/gateway ci --omit=dev
COPY gateway/tsconfig.json /app/gateway/
COPY gateway/src /app/gateway/src
RUN npm --prefix /app/gateway run build

# Pinned TrueForge standalone runtime (@truefoundry/trueforge@0.188.0)
COPY infra/trueforge/package.json infra/trueforge/package-lock.json /app/infra/trueforge/
RUN npm --prefix /app/infra/trueforge ci --omit=dev

# Nexora Domain MCP servers (stay 127.0.0.1-private inside container)
COPY mcp-servers/shared /app/mcp-servers/shared
COPY mcp-servers/nexora-hr-mcp/package.json mcp-servers/nexora-hr-mcp/package-lock.json /app/mcp-servers/nexora-hr-mcp/
COPY mcp-servers/nexora-it-access-mcp/package.json mcp-servers/nexora-it-access-mcp/package-lock.json /app/mcp-servers/nexora-it-access-mcp/
COPY mcp-servers/nexora-ticketing-mcp/package.json mcp-servers/nexora-ticketing-mcp/package-lock.json /app/mcp-servers/nexora-ticketing-mcp/
RUN npm --prefix /app/mcp-servers/nexora-hr-mcp ci \
 && npm --prefix /app/mcp-servers/nexora-it-access-mcp ci \
 && npm --prefix /app/mcp-servers/nexora-ticketing-mcp ci

COPY mcp-servers/nexora-hr-mcp /app/mcp-servers/nexora-hr-mcp
COPY mcp-servers/nexora-it-access-mcp /app/mcp-servers/nexora-it-access-mcp
COPY mcp-servers/nexora-ticketing-mcp /app/mcp-servers/nexora-ticketing-mcp

COPY backend /app/backend
COPY agent-config /app/agent-config
COPY skills /app/skills
COPY infra/nginx.api.conf /app/infra/nginx.api.conf
COPY infra/start-all-in-one.sh /app/infra/start-all-in-one.sh

RUN sed -i 's/\r$//' /app/infra/start-all-in-one.sh \
 && chmod +x /app/infra/start-all-in-one.sh \
 && mkdir -p /tmp/accesspilot-data /tmp/nginx_client_body /tmp/nginx_proxy /tmp/nginx_fastcgi /tmp/nginx_uwsgi /tmp/nginx_scgi \
 && chmod -R 777 /tmp/accesspilot-data /tmp/nginx_client_body /tmp/nginx_proxy /tmp/nginx_fastcgi /tmp/nginx_uwsgi /tmp/nginx_scgi /app/infra/trueforge

EXPOSE 7860
CMD ["/bin/bash", "/app/infra/start-all-in-one.sh"]
