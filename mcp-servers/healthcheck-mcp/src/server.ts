import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const HOST = process.env.MCP_HEALTHCHECK_HOST ?? '127.0.0.1';
const PORT = Number(process.env.MCP_HEALTHCHECK_PORT ?? '8792');

function createHealthcheckServer(): McpServer {
  const server = new McpServer({
    name: 'accesspilot-healthcheck',
    version: '0.1.0',
  });

  server.registerTool(
    'health_check',
    {
      title: 'AccessPilot Health Check',
      description:
        'Read-only health check returning synthetic helpdesk subsystem status and server timestamp.',
      inputSchema: {
        scope: z
          .enum(['all', 'it', 'hr'])
          .optional()
          .describe('Optional subsystem scope to inspect (all, it, or hr).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ scope }) => {
      const targetScope = scope ?? 'all';
      const payload = {
        status: 'ok',
        service: 'accesspilot-healthcheck-mcp',
        scope: targetScope,
        read_only: true,
        synthetic_mode: true,
        checked_at: new Date().toISOString(),
        subsystems: {
          it_helpdesk: { status: 'healthy', synthetic: true },
          hr_helpdesk: { status: 'healthy', synthetic: true },
        },
      };

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  return server;
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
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

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `${HOST}:${PORT}`}`);

  if (url.pathname === '/healthz' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        service: 'accesspilot-healthcheck-mcp',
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
          error: { code: -32000, message: 'Method not allowed on stateless MCP endpoint.' },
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

    const mcpServer = createHealthcheckServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void mcpServer.close();
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          service: 'accesspilot-healthcheck-mcp',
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

httpServer.listen(PORT, HOST, () => {
  console.log(
    JSON.stringify({
      level: 'info',
      service: 'accesspilot-healthcheck-mcp',
      message: `Listening on http://${HOST}:${PORT}/mcp`,
    }),
  );
});
