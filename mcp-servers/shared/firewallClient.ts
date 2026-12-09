import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const FORBIDDEN_LLM_KEYS = new Set([
  'approved',
  'is_approved',
  'approval',
  'approval_proof',
  'approval_bridge_id',
  'actor_id',
  'requester_id',
  'user_id',
  'role',
  'actor_role',
  'bypass_policy',
  'policy_override',
]);

const MAX_TOOL_OUTPUT_CHARS = 12000;

function loadDotEnvIfNeeded(): void {
  const envPath = path.join(REPO_ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfNeeded();

export function getFirewallRuntimeConfig(): {
  backendBaseUrl: string;
  internalServiceToken: string;
} {
  const backendHost = process.env.BACKEND_HOST ?? '127.0.0.1';
  const backendPort = process.env.BACKEND_PORT ?? '8000';
  const backendBaseUrl =
    process.env.ACCESSPILOT_BACKEND_URL ?? `http://${backendHost}:${backendPort}`;
  const internalServiceToken =
    process.env.INTERNAL_SERVICE_TOKEN?.trim() || 'dev-only-internal-service-token';
  return { backendBaseUrl, internalServiceToken };
}

export function signActingContext(
  secret: string,
  sessionId: string,
  actingUserId: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${actingUserId}`)
    .digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function readSingleHeader(
  headers: http.IncomingHttpHeaders,
  name: string,
): string | undefined {
  const raw = headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0]?.trim();
  return typeof raw === 'string' ? raw.trim() : undefined;
}

export interface McpToolCallResult {
  [key: string]: unknown;
  isError?: boolean;
  content: Array<{ type: 'text'; text: string }>;
}

function boundJsonText(obj: unknown): string {
  const raw = JSON.stringify(obj, null, 2);
  if (raw.length <= MAX_TOOL_OUTPUT_CHARS) return raw;
  return JSON.stringify(
    {
      ok: true,
      truncated: true,
      preview: raw.slice(0, MAX_TOOL_OUTPUT_CHARS - 200),
      note: 'Output bounded by MCP server response limit.',
    },
    null,
    2,
  );
}

function mcpError(status: number, code: string, message: string): McpToolCallResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            ok: false,
            error_code: code,
            http_status: status,
            message,
          },
          null,
          2,
        ),
      },
    ],
  };
}

export async function invokePolicyFirewallTool(options: {
  mcpServerName: 'nexora-hr-mcp' | 'nexora-it-access-mcp' | 'nexora-ticketing-mcp';
  toolName: string;
  args: Record<string, unknown>;
  requestHeaders: http.IncomingHttpHeaders;
}): Promise<McpToolCallResult> {
  const { mcpServerName, toolName, args, requestHeaders } = options;

  // Defensive check against unexpected authorization/identity fields injected in args.
  for (const key of Object.keys(args)) {
    if (FORBIDDEN_LLM_KEYS.has(key)) {
      return mcpError(
        403,
        'POLICY_FORBIDDEN_ARGUMENT',
        `Argument '${key}' is forbidden by the AccessPilot Policy Firewall.`,
      );
    }
  }

  const actingUserId = readSingleHeader(requestHeaders, 'x-acting-user-id');
  const sessionId = readSingleHeader(requestHeaders, 'x-trueforge-session-id');
  const contextHmac = readSingleHeader(requestHeaders, 'x-acting-user-hmac');
  const approvalBridgeId = readSingleHeader(requestHeaders, 'x-approval-bridge-id');
  const approvalProof = readSingleHeader(requestHeaders, 'x-approval-proof');
  const correlationId = readSingleHeader(requestHeaders, 'x-correlation-id');
  const testFailureMode = readSingleHeader(requestHeaders, 'x-test-failure-mode');

  const { backendBaseUrl, internalServiceToken } = getFirewallRuntimeConfig();

  if (internalServiceToken.length < 16) {
    return mcpError(
      500,
      'FIREWALL_CONFIG_ERROR',
      'Server INTERNAL_SERVICE_TOKEN must be at least 16 characters.',
    );
  }

  if (!actingUserId || !sessionId || !contextHmac) {
    return mcpError(
      401,
      'UNAUTHENTICATED_MCP_CALL',
      'Missing trusted server-side session context headers (x-acting-user-id / x-acting-user-hmac).',
    );
  }

  const expectedSig = signActingContext(internalServiceToken, sessionId, actingUserId);
  if (!safeEqualHex(contextHmac, expectedSig)) {
    return mcpError(
      403,
      'INVALID_SESSION_SIGNATURE',
      'Invalid acting-user session signature.',
    );
  }

  const forwardHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Internal-Service-Token': internalServiceToken,
    'X-Acting-User-Id': actingUserId,
    'X-Trueforge-Session-Id': sessionId,
  };
  if (approvalBridgeId) forwardHeaders['X-Approval-Bridge-Id'] = approvalBridgeId;
  if (approvalProof) forwardHeaders['X-Approval-Proof'] = approvalProof;
  if (correlationId) forwardHeaders['X-Correlation-Id'] = correlationId;
  if (testFailureMode) forwardHeaders['X-Test-Failure-Mode'] = testFailureMode;

  let response: Response;
  try {
    response = await fetch(`${backendBaseUrl}/api/v1/firewall/tools/execute`, {
      method: 'POST',
      headers: forwardHeaders,
      body: JSON.stringify({
        mcp_server: mcpServerName,
        tool_name: toolName,
        arguments: args,
      }),
    });
  } catch (err) {
    return mcpError(
      503,
      'BACKEND_UNAVAILABLE',
      err instanceof Error ? err.message : 'Failed to reach Policy Firewall backend.',
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = await response.json();
  } catch {
    parsedBody = null;
  }

  if (!response.ok) {
    const detail =
      parsedBody &&
      typeof parsedBody === 'object' &&
      'detail' in parsedBody &&
      typeof (parsedBody as { detail: unknown }).detail === 'string'
        ? (parsedBody as { detail: string }).detail
        : `Policy Firewall rejected request with HTTP ${response.status}.`;
    return mcpError(response.status, 'POLICY_FIREWALL_DENIED', detail);
  }

  return {
    content: [
      {
        type: 'text',
        text: boundJsonText(parsedBody),
      },
    ],
  };
}

export function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function startMcpHttpListener(options: {
  serviceName: string;
  host: string;
  port: number;
  onMcpPost: (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    body: unknown,
  ) => Promise<void>;
}): http.Server {
  const { serviceName, host, port, onMcpPost } = options;
  const httpServer = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `${host}:${port}`}`);

    if (url.pathname === '/healthz' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: serviceName,
          mcp_endpoint: '/mcp',
        }),
      );
      return;
    }

    if (url.pathname === '/mcp') {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: 'Method not allowed on stateless MCP endpoint.',
            },
            id: null,
          }),
        );
        return;
      }

      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32700, message: 'Parse error: invalid JSON payload.' },
            id: null,
          }),
        );
        return;
      }

      try {
        await onMcpPost(req, res, body);
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            service: serviceName,
            message: err instanceof Error ? err.message : String(err),
          }),
        );
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              error: { code: -32603, message: 'Internal MCP server error' },
              id: null,
            }),
          );
        }
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  httpServer.listen(port, host, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        service: serviceName,
        message: `Listening on http://${host}:${port}/mcp`,
      }),
    );
  });

  return httpServer;
}
