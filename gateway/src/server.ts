import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  isEventDelta,
  mergeEventDelta,
  type TrueForge,
  type TrueForgeApi,
} from '@truefoundry/trueforge-sdk';
import { loadConfig, type GatewayConfig } from './config.js';
import {
  armFirewallBridgeInBackend,
  buildTurnMcpHeaders,
  createFirewallBridgeInBackend,
  decideFirewallBridgeInBackend,
  GatewayAuthError,
  listFirewallBridgesFromBackend,
  verifyBackendEmployee,
  type AuthenticatedEmployee,
} from './firewallBridge.js';
import {
  bootstrapTrueForge,
  createTrueForgeClient,
  formatTrueForgeError,
} from './trueforgeClient.js';

const CreateSessionBody = z.object({
  agentName: z.string().trim().min(2).optional(),
  title: z.string().trim().min(1).max(256).optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});

const CreateTurnBody = z.object({
  message: z.string().trim().min(1),
  previousTurnId: z.string().trim().min(1).optional(),
});

const ApprovalEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('user.tool_approval'),
    threadId: z.string().min(1),
    toolCallId: z.string().min(1),
    decision: z.enum(['allow', 'deny']),
    reason: z.string().optional(),
  }),
  z.object({
    type: z.literal('user.tool_response'),
    threadId: z.string().min(1),
    toolCallId: z.string().min(1),
    content: z.string().min(1),
  }),
  z.object({
    type: z.literal('user.mcp_auth_continue'),
  }),
]);

const CreateTurnEventsBody = z.object({
  events: z.array(ApprovalEventSchema).min(1),
});

const DecideBridgeBody = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().min(3).max(500),
  expected_version: z.number().int().min(1),
});

function handleRouteError(res: Response, err: unknown): void {
  const safeErr = formatTrueForgeError(err);
  res.status(safeErr.status).json({ error: safeErr });
}

function resolveGatewayTestFailureMode(
  config: GatewayConfig,
  req: Request,
  actorRole?: string,
): string | undefined {
  const raw = req.headers['x-test-failure-mode'];
  const val = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  if (!val) return undefined;
  const envOk = ['development', 'test'].includes(config.APP_ENV.toLowerCase());
  const flagOk = config.ENABLE_FAILURE_INJECTION.toLowerCase() === 'true';
  if (!envOk || !flagOk) {
    throw new GatewayAuthError(
      403,
      'FAILURE_INJECTION_DISABLED',
      'Test failure injection is disabled outside authorized development/test environments.',
    );
  }
  if (actorRole && actorRole !== 'it_admin') {
    throw new GatewayAuthError(
      403,
      'FAILURE_INJECTION_FORBIDDEN',
      'Test failure injection header is restricted to it_admin callers.',
    );
  }
  return val;
}

async function requireSessionAccess(
  client: TrueForge,
  config: GatewayConfig,
  req: Request,
  sessionId: string,
): Promise<{
  user: AuthenticatedEmployee;
  session: TrueForgeApi.GetSessionResponse;
}> {
  const user = await verifyBackendEmployee(config, req.headers.authorization);
  const session = await client.sessions.get(sessionId);
  const ownerId = session.data.metadata?.owner_employee_id;
  if (ownerId !== user.id && user.role !== 'auditor') {
    throw new GatewayAuthError(
      403,
      'FORBIDDEN_SESSION',
      'Authenticated employee does not own this TrueForge session.',
    );
  }
  return { user, session };
}

function stripHiddenReasoning<T>(payload: T): T {
  if (!payload || typeof payload !== 'object') return payload;
  if (Array.isArray(payload)) {
    return payload.map((item) => stripHiddenReasoning(item)) as unknown as T;
  }
  const obj = { ...(payload as Record<string, unknown>) };
  delete obj.thinkingBlocks;
  delete obj.thinking_blocks;
  delete obj.providerSpecificFields;
  delete obj.provider_specific_fields;
  delete obj.thoughtSignature;
  delete obj.thought_signature;
  if (obj.event && typeof obj.event === 'object') {
    obj.event = stripHiddenReasoning(obj.event);
  }
  if (Array.isArray(obj.toolCalls)) {
    obj.toolCalls = obj.toolCalls.map((tc) => stripHiddenReasoning(tc));
  }
  if (Array.isArray(obj.tool_calls)) {
    obj.tool_calls = obj.tool_calls.map((tc) => stripHiddenReasoning(tc));
  }
  return obj as T;
}

function resolveToolCallDetails(
  modelMessages: Map<string, TrueForgeApi.ModelMessageEvent>,
  ref: TrueForgeApi.ToolCallRef,
): {
  serverName: string;
  toolName: string;
  args: Record<string, unknown>;
} | null {
  const msg = modelMessages.get(ref.sourceEventId);
  const toolCall = msg?.toolCalls?.find((tc) => tc.id === ref.id);
  if (!toolCall) return null;

  let parsedArgs: Record<string, unknown> = {};
  if (toolCall.function.arguments) {
    try {
      const candidate = JSON.parse(toolCall.function.arguments);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedArgs = candidate as Record<string, unknown>;
      }
    } catch {
      parsedArgs = {};
    }
  }

  if (toolCall.toolInfo.type === 'mcp') {
    return {
      serverName: toolCall.toolInfo.serverName,
      toolName: toolCall.toolInfo.name,
      args: parsedArgs,
    };
  }

  // Deferred MCP tools execute through TrueForge system `call_tool` wrapper `{ mcp_server, tool_name, input }`
  if (
    toolCall.toolInfo.type === 'truefoundry-system' &&
    toolCall.toolInfo.name === 'call_tool' &&
    typeof parsedArgs.mcp_server === 'string' &&
    typeof parsedArgs.tool_name === 'string'
  ) {
    const innerArgs =
      parsedArgs.input &&
      typeof parsedArgs.input === 'object' &&
      !Array.isArray(parsedArgs.input)
        ? (parsedArgs.input as Record<string, unknown>)
        : {};
    return {
      serverName: parsedArgs.mcp_server,
      toolName: parsedArgs.tool_name,
      args: innerArgs,
    };
  }

  return null;
}

async function streamTurnWithFirewall(options: {
  res: Response;
  client: TrueForge;
  config: GatewayConfig;
  userId: string;
  sessionId: string;
  initialTurnId?: string;
  stream: AsyncIterable<TrueForgeApi.TurnStreamingEvent>;
  markClosed: () => void;
  isClientClosed?: () => boolean;
}): Promise<void> {
  const { res, client, config, userId, sessionId, stream, markClosed, isClientClosed } = options;
  let currentTurnId = options.initialTurnId ?? '';
  const modelMessages = new Map<string, TrueForgeApi.ModelMessageEvent>();

  const safeWrite = (chunk: string) => {
    if (isClientClosed?.() || res.writableEnded || res.destroyed) return;
    try {
      res.write(chunk);
    } catch {
      // Client SSE socket disconnected; keep processing TrueForge HITL turn cleanly.
    }
  };

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  for await (const event of stream) {
    if (event.type === 'turn.created') {
      currentTurnId = event.turnId;
    } else if (event.type === 'model.message') {
      modelMessages.set(event.id, structuredClone(event));
    } else if (isEventDelta(event)) {
      const base = modelMessages.get(event.id);
      if (base) {
        mergeEventDelta(base, event);
      }
    }

    const sanitizedEvent = stripHiddenReasoning(event);
    safeWrite(`event: ${event.type}\n`);
    safeWrite(`id: ${event.id}\n`);
    safeWrite(`data: ${JSON.stringify(sanitizedEvent)}\n\n`);

    if (event.type === 'tool.approval_required' && currentTurnId) {
      for (const ref of event.toolCalls) {
        const resolved = resolveToolCallDetails(modelMessages, ref);
        if (!resolved) continue;

        const bridgeResult = await createFirewallBridgeInBackend(config, userId, {
          trueforge_session_id: sessionId,
          trueforge_turn_id: currentTurnId,
          trueforge_thread_id: event.threadId,
          trueforge_tool_call_id: ref.id,
          mcp_server: resolved.serverName,
          tool_name: resolved.toolName,
          arguments: resolved.args,
        });

        if (bridgeResult.ok) {
          safeWrite(`event: firewall.approval_pending\n`);
          safeWrite(`data: ${JSON.stringify(bridgeResult.bridge)}\n\n`);
        } else {
          await client.sessions
            .createTurnEvents(sessionId, currentTurnId, {
              events: [
                {
                  type: 'user.tool_approval',
                  threadId: event.threadId,
                  toolCallId: ref.id,
                  approval: { status: 'deny', reason: bridgeResult.detail },
                },
              ],
            })
            .catch(() => undefined);

          safeWrite(`event: firewall.bridge_denied\n`);
          safeWrite(
            `data: ${JSON.stringify({
              tool_call_id: ref.id,
              mcp_server: resolved.serverName,
              tool_name: resolved.toolName,
              status: bridgeResult.status,
              detail: bridgeResult.detail,
            })}\n\n`,
          );
        }
      }
    }
  }

  markClosed();
  if (!res.writableEnded && !res.destroyed) {
    res.end();
  }
}

export function createGatewayApp(config = loadConfig()) {
  const app = express();
  const client = createTrueForgeClient(config);

  const allowedOrigins = new Set(
    config.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  );

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization,Content-Type,X-Test-Failure-Mode',
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      console.log(
        JSON.stringify({
          level: 'info',
          service: 'accesspilot-gateway',
          method: req.method,
          path: req.path,
          status: res.statusCode,
          duration_ms: Date.now() - start,
        }),
      );
    });
    next();
  });

  app.get('/healthz', async (_req: Request, res: Response) => {
    try {
      const [me, models, mcpServers] = await Promise.all([
        client.auth.me(),
        client.models.list(),
        client.mcpServers.list(),
      ]);
      res.json({
        status: 'ok',
        service: 'accesspilot-gateway',
        trueforge: {
          reachable: true,
          auth_type: me.data.type,
          configured_models: models.data.map((m) => m.name),
          configured_mcp_servers: mcpServers.data.map((s) => ({
            name: s.name,
            auth_status: s.authStatus,
          })),
        },
      });
    } catch (err) {
      const safeErr = formatTrueForgeError(err);
      res.status(503).json({
        status: 'degraded',
        service: 'accesspilot-gateway',
        trueforge: { reachable: false },
        error: safeErr,
      });
    }
  });

  app.post('/api/gateway/bootstrap', async (_req: Request, res: Response) => {
    try {
      const report = await bootstrapTrueForge(client, config);
      res.json({ data: report });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/gateway/capabilities', async (req: Request, res: Response) => {
    try {
      await verifyBackendEmployee(config, req.headers.authorization);
      const [me, capsResp, mcpResp, agentsPage] = await Promise.all([
        client.auth.me(),
        client.server.getCapabilities(),
        client.mcpServers.list(),
        client.agents.list({ agentName: config.ACCESSPILOT_AGENT_NAME }),
      ]);
      const baseAgent = [];
      for await (const ag of agentsPage) {
        if (ag.name === config.ACCESSPILOT_AGENT_NAME) {
          baseAgent.push(ag);
          break;
        }
      }
      const manifest = baseAgent[0]?.manifest;
      const mcpList = manifest?.mcpServers ?? [];
      res.json({
        data: {
          trueforge_reachable: true,
          auth_mode: me.data.type,
          capabilities: capsResp.data,
          mcp_servers: mcpResp.data.map((s) => ({
            name: s.name,
            auth_status: s.authStatus,
          })),
          context_engineering: {
            compaction_enabled: manifest?.config?.contextManagement?.compaction?.enabled ?? true,
            compaction_trigger_tokens:
              manifest?.config?.contextManagement?.compaction?.trigger?.value ??
              config.ACCESSPILOT_COMPACTION_TRIGGER_TOKENS,
            large_tool_response_enabled:
              manifest?.config?.contextManagement?.largeToolResponse?.enabled ?? true,
            deferred_mcp_servers: mcpList
              .filter((m) => m.preload === false)
              .map((m) => m.name),
            preloaded_tools_count: mcpList.reduce(
              (acc, m) => acc + (m.preloadTools?.length ?? 0),
              0,
            ),
            total_enabled_tools_count: mcpList.reduce(
              (acc, m) => acc + (m.enableTools?.length ?? 0),
              0,
            ),
          },
          memory_provider: {
            status: capsResp.data.memory?.enabled ? 'ACTIVE' : 'BLOCKED',
            reason:
              capsResp.data.memory?.reason ??
              (capsResp.data.memory?.enabled
                ? undefined
                : 'No Zep memory provider configured in TrueForge.'),
          },
          sandbox_provider: {
            status: capsResp.data.sandbox.enabled ? 'ACTIVE' : 'BLOCKED',
            host_platform: process.platform,
            reason: capsResp.data.sandbox.enabled
              ? undefined
              : 'Daytona API key not configured and LocalSandboxProvider supports macOS/Linux only.',
          },
          skills: {
            enabled: capsResp.data.skill.enabled,
            reason: capsResp.data.skill.reason,
          },
        },
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/gateway/sessions', async (req: Request, res: Response) => {
    const parsed = CreateSessionBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const user = await verifyBackendEmployee(config, req.headers.authorization);
      const agentName = parsed.data.agentName ?? config.ACCESSPILOT_AGENT_NAME;
      const created = await client.sessions.create({
        agent: { name: agentName },
        metadata: {
          ...(parsed.data.metadata ?? {}),
          owner_employee_id: user.id,
          owner_employee_code: user.employee_code,
          owner_role: user.role,
        },
      });
      if (parsed.data.title) {
        const updated = await client.sessions.update(created.data.id, {
          title: parsed.data.title,
        });
        res.status(201).json(updated);
        return;
      }
      res.status(201).json(created);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/gateway/sessions', async (req: Request, res: Response) => {
    try {
      const user = await verifyBackendEmployee(config, req.headers.authorization);
      const sessions: TrueForgeApi.Session[] = [];
      for await (const s of await client.sessions.list()) {
        const ownerId = s.metadata?.owner_employee_id;
        if (ownerId === user.id || user.role === 'auditor') {
          sessions.push(s);
          if (sessions.length >= 50) break;
        }
      }
      res.json({ data: sessions });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get(
    '/api/gateway/sessions/:sessionId',
    async (req: Request, res: Response) => {
      try {
        const { session } = await requireSessionAccess(
          client,
          config,
          req,
          String(req.params.sessionId),
        );
        res.json(session);
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.get(
    '/api/gateway/sessions/:sessionId/turns',
    async (req: Request, res: Response) => {
      try {
        const sessionId = String(req.params.sessionId);
        await requireSessionAccess(client, config, req, sessionId);
        const turns: TrueForgeApi.Turn[] = [];
        for await (const t of await client.sessions.listTurns(sessionId)) {
          turns.push(t);
        }
        res.json({ data: turns });
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.get(
    '/api/gateway/sessions/:sessionId/events',
    async (req: Request, res: Response) => {
      try {
        const sessionId = String(req.params.sessionId);
        await requireSessionAccess(client, config, req, sessionId);
        const items: TrueForgeApi.SessionEventItem[] = [];
        for await (const item of await client.sessions.listEvents(sessionId)) {
          items.push(stripHiddenReasoning(item));
        }
        items.reverse();
        res.json({ data: items });
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.get(
    '/api/gateway/sessions/:sessionId/turns/:turnId/events',
    async (req: Request, res: Response) => {
      try {
        const sessionId = String(req.params.sessionId);
        await requireSessionAccess(client, config, req, sessionId);
        const events: TrueForgeApi.SessionEvent[] = [];
        for await (const ev of await client.sessions.listTurnEvents(
          sessionId,
          String(req.params.turnId),
          { order: 'asc' },
        )) {
          events.push(ev);
        }
        res.json({ data: events });
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.post(
    '/api/gateway/sessions/:sessionId/turns',
    async (req: Request, res: Response) => {
      const parsed = CreateTurnBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      try {
        const sessionId = String(req.params.sessionId);
        const { user } = await requireSessionAccess(client, config, req, sessionId);
        const testFailureMode = resolveGatewayTestFailureMode(config, req, user.role);
        const mcpHeaders = buildTurnMcpHeaders(
          config,
          sessionId,
          user.id,
          undefined,
          undefined,
          testFailureMode,
        );
        const turn = await client.sessions.createTurn(
          sessionId,
          {
            input: [{ type: 'user.message', content: parsed.data.message }],
            ...(parsed.data.previousTurnId
              ? { previousTurnId: parsed.data.previousTurnId }
              : {}),
          },
          {
            headers: {
              'x-tfg-mcp-headers': JSON.stringify(mcpHeaders),
            },
          },
        );
        res.status(202).json(turn);
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.post(
    '/api/gateway/sessions/:sessionId/turns/stream',
    async (req: Request, res: Response) => {
      const parsed = CreateTurnBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const sessionId = String(req.params.sessionId);
      let clientClosed = false;
      let streamClosed = false;

      req.socket?.setKeepAlive?.(true);
      res.on('close', () => {
        if (!streamClosed && !res.writableEnded) {
          // Detach SSE writer without cancelling the underlying TrueForge turn so HITL approvals & reconnects stay alive.
          clientClosed = true;
        }
      });

      try {
        const { user } = await requireSessionAccess(client, config, req, sessionId);
        const testFailureMode = resolveGatewayTestFailureMode(config, req, user.role);
        const mcpHeaders = buildTurnMcpHeaders(
          config,
          sessionId,
          user.id,
          undefined,
          undefined,
          testFailureMode,
        );
        const stream = await client.sessions.createTurnStream(
          sessionId,
          {
            input: [{ type: 'user.message', content: parsed.data.message }],
            ...(parsed.data.previousTurnId
              ? { previousTurnId: parsed.data.previousTurnId }
              : {}),
          },
          {
            timeoutInSeconds: 600,
            headers: {
              'x-tfg-mcp-headers': JSON.stringify(mcpHeaders),
            },
          },
        );

        await streamTurnWithFirewall({
          res,
          client,
          config,
          userId: user.id,
          sessionId,
          stream,
          markClosed: () => {
            streamClosed = true;
          },
          isClientClosed: () => clientClosed,
        });
      } catch (err) {
        streamClosed = true;
        const safeErr = formatTrueForgeError(err);
        if (!clientClosed && !res.headersSent) {
          res.status(safeErr.status).json({ error: safeErr });
          return;
        }
        if (!clientClosed && !res.writableEnded && !res.destroyed) {
          res.write(`event: gateway.error\n`);
          res.write(`data: ${JSON.stringify(safeErr)}\n\n`);
          res.end();
        }
      }
    },
  );

  app.get(
    '/api/gateway/sessions/:sessionId/turns/:turnId/subscribe',
    async (req: Request, res: Response) => {
      const sessionId = String(req.params.sessionId);
      const turnId = String(req.params.turnId);
      const fromEventId =
        typeof req.query.fromEventId === 'string'
          ? req.query.fromEventId
          : undefined;
      const afterEventId =
        typeof req.query.afterEventId === 'string'
          ? req.query.afterEventId
          : undefined;

      const abortController = new AbortController();
      let subscribeClosed = false;
      res.on('close', () => {
        if (!subscribeClosed && !res.writableEnded) {
          abortController.abort();
        }
      });

      try {
        const { user } = await requireSessionAccess(client, config, req, sessionId);
        const stream = await client.sessions.subscribeToTurn(
          sessionId,
          turnId,
          {
            ...(fromEventId ? { fromEventId } : {}),
            ...(afterEventId ? { afterEventId } : {}),
          },
          { abortSignal: abortController.signal, timeoutInSeconds: 600 },
        );

        await streamTurnWithFirewall({
          res,
          client,
          config,
          userId: user.id,
          sessionId,
          initialTurnId: turnId,
          stream,
          markClosed: () => {
            subscribeClosed = true;
          },
        });
      } catch (err) {
        subscribeClosed = true;
        const safeErr = formatTrueForgeError(err);
        if (!res.headersSent) {
          res.status(safeErr.status).json({ error: safeErr });
          return;
        }
        res.write(`event: gateway.error\n`);
        res.write(`data: ${JSON.stringify(safeErr)}\n\n`);
        res.end();
      }
    },
  );

  app.post(
    '/api/gateway/sessions/:sessionId/turns/:turnId/events',
    async (req: Request, res: Response) => {
      const parsed = CreateTurnEventsBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      if (
        parsed.data.events.some(
          (ev) => ev.type === 'user.tool_approval' && ev.decision === 'allow',
        )
      ) {
        res.status(403).json({
          error: {
            status: 403,
            code: 'APPROVAL_BRIDGE_REQUIRED',
            message:
              'Direct user.tool_approval allow is disabled; decide approvals through /api/gateway/approvals/:bridgeId/decide with an authorized human JWT.',
          },
        });
        return;
      }

      try {
        const sessionId = String(req.params.sessionId);
        await requireSessionAccess(client, config, req, sessionId);

        const mappedEvents: TrueForgeApi.TurnUserEventMessage[] =
          parsed.data.events.map((ev) => {
            if (ev.type === 'user.tool_approval') {
              return {
                type: 'user.tool_approval',
                threadId: ev.threadId,
                toolCallId: ev.toolCallId,
                approval: {
                  status: 'deny',
                  ...(ev.reason ? { reason: ev.reason } : {}),
                },
              };
            }
            if (ev.type === 'user.tool_response') {
              return {
                type: 'user.tool_response',
                threadId: ev.threadId,
                toolCallId: ev.toolCallId,
                content: ev.content,
              };
            }
            return { type: 'user.mcp_auth_continue' };
          });

        const result = await client.sessions.createTurnEvents(
          sessionId,
          String(req.params.turnId),
          { events: mappedEvents },
        );
        res.json(result);
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.get('/api/gateway/approvals', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) {
        throw new GatewayAuthError(
          401,
          'AUTHENTICATION_REQUIRED',
          'Authorization Bearer token is required.',
        );
      }
      const statusFilter =
        typeof req.query.status_filter === 'string'
          ? req.query.status_filter
          : undefined;
      const sessionId =
        typeof req.query.session_id === 'string' ? req.query.session_id : undefined;
      const bridges = await listFirewallBridgesFromBackend(config, authHeader, {
        status_filter: statusFilter,
        session_id: sessionId,
      });
      res.json({ data: bridges });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post(
    '/api/gateway/approvals/:bridgeId/decide',
    async (req: Request, res: Response) => {
      const parsed = DecideBridgeBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
          throw new GatewayAuthError(
            401,
            'AUTHENTICATION_REQUIRED',
            'Human approver Bearer JWT is required.',
          );
        }
        const approver = await verifyBackendEmployee(config, authHeader);
        const testFailureMode = resolveGatewayTestFailureMode(config, req, approver.role);
        const decisionResult = await decideFirewallBridgeInBackend(
          config,
          authHeader,
          String(req.params.bridgeId),
          parsed.data,
        );
        const { bridge, approval_proof_token } = decisionResult;

        if (parsed.data.decision === 'approved') {
          if (!approval_proof_token) {
            throw new GatewayAuthError(
              500,
              'MISSING_APPROVAL_PROOF',
              'Backend approved bridge without returning single-use proof token.',
            );
          }
          const armedBridge = await armFirewallBridgeInBackend(
            config,
            bridge.id,
            approval_proof_token,
          );
          const mcpHeaders = buildTurnMcpHeaders(
            config,
            armedBridge.trueforge_session_id,
            armedBridge.requester_id,
            {
              mcpServer: armedBridge.mcp_server,
              bridgeId: armedBridge.id,
              proof: approval_proof_token,
            },
            undefined,
            testFailureMode,
          );
          const resumeResult = await client.sessions.createTurnEvents(
            armedBridge.trueforge_session_id,
            armedBridge.trueforge_turn_id,
            {
              events: [
                {
                  type: 'user.tool_approval',
                  threadId: armedBridge.trueforge_thread_id,
                  toolCallId: armedBridge.trueforge_tool_call_id,
                  approval: { status: 'allow' },
                },
              ],
            },
            {
              headers: {
                'x-tfg-mcp-headers': JSON.stringify(mcpHeaders),
              },
            },
          );
          res.json({
            data: {
              bridge: armedBridge,
              trueforge_resume: resumeResult.data,
            },
          });
          return;
        }

        const denyResume = await client.sessions.createTurnEvents(
          bridge.trueforge_session_id,
          bridge.trueforge_turn_id,
          {
            events: [
              {
                type: 'user.tool_approval',
                threadId: bridge.trueforge_thread_id,
                toolCallId: bridge.trueforge_tool_call_id,
                approval: { status: 'deny', reason: parsed.data.reason },
              },
            ],
          },
        );
        res.json({
          data: {
            bridge,
            trueforge_resume: denyResume.data,
          },
        });
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.post(
    '/api/gateway/sessions/:sessionId/cancel',
    async (req: Request, res: Response) => {
      try {
        const sessionId = String(req.params.sessionId);
        await requireSessionAccess(client, config, req, sessionId);
        const result = await client.sessions.cancel(sessionId);
        res.json(result);
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  app.post('/api/gateway/guardian/review', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const user = await verifyBackendEmployee(config, authHeader);
      const body = (req.body ?? {}) as {
        action_type?: string;
        arguments?: Record<string, unknown>;
      };
      if (!body.action_type || typeof body.action_type !== 'string') {
        res.status(400).json({ error: { code: 'INVALID_BODY', message: 'action_type is required.' } });
        return;
      }

      const session = await client.sessions.create({
        agent: { name: 'accesspilot-guardian-agent' },
        metadata: {
          owner_employee_id: user.id,
          owner_employee_code: user.employee_code,
          owner_role: user.role,
          title: `Guardian Review: ${body.action_type}`,
        },
      });
      const mcpHeaders = buildTurnMcpHeaders(config, session.data.id, user.id);
      const prompt =
        `Review proposed action_type='${body.action_type}' with arguments=${JSON.stringify(body.arguments ?? {})}. ` +
        `Run it_simulate_permission_change and guardian_evaluate_plan, inspect relevant policy & missing info, and return ONLY JSON.`;

      const stream = await client.sessions.createTurnStream(
        session.data.id,
        { input: [{ type: 'user.message', content: prompt }] },
        {
          timeoutInSeconds: 120,
          headers: { 'x-tfg-mcp-headers': JSON.stringify(mcpHeaders) },
        },
      );

      let guardianText = '';
      for await (const ev of stream) {
        if (ev.type === 'turn.done' && ev.state && 'output' in ev.state) {
          const out = ev.state.output;
          if (out && 'content' in out && typeof out.content === 'string') {
            guardianText = out.content;
          }
        }
      }

      let parsedGuardian: Record<string, unknown> | undefined;
      try {
        const jsonMatch = guardianText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsedGuardian = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
        }
      } catch {
        parsedGuardian = undefined;
      }

      const backendRes = await fetch(`${config.backendBaseUrl}/api/v1/modules/guardian/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: JSON.stringify({
          action_type: body.action_type,
          arguments: body.arguments ?? {},
          trueforge_session_id: session.data.id,
          ...(parsedGuardian ? { specialist_output: parsedGuardian } : {}),
        }),
      });
      const backendData = await backendRes.json();
      res.status(backendRes.status).json({
        data: {
          trueforge_session_id: session.data.id,
          guardian_agent: 'accesspilot-guardian-agent',
          specialist_raw_output: guardianText,
          guardian_review: backendData,
        },
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post(
    '/api/gateway/radar/jobs/:jobCode/dispatch',
    async (req: Request, res: Response) => {
      try {
        const authHeader = req.headers.authorization;
        const user = await verifyBackendEmployee(config, authHeader);
        const testFailureMode = resolveGatewayTestFailureMode(config, req, user.role);
        if (!['it_admin', 'hr_admin'].includes(user.role)) {
          throw new GatewayAuthError(
            403,
            'FORBIDDEN_ROLE',
            'Only it_admin or hr_admin can dispatch Problem Radar jobs to TrueForge.',
          );
        }
        const jobCode = String(req.params.jobCode);
        const jobsRes = await fetch(`${config.backendBaseUrl}/api/v1/modules/radar/jobs`, {
          headers: authHeader ? { Authorization: authHeader } : {},
        });
        const jobs = (await jobsRes.json()) as Array<{
          job_code: string;
          title: string;
          summary: string;
          recommended_workflow: string;
          evidence: Record<string, unknown>;
        }>;
        const target = jobs.find((j) => j.job_code === jobCode);
        if (!target) {
          res.status(404).json({ error: { code: 'RADAR_JOB_NOT_FOUND', message: `Radar job ${jobCode} not found.` } });
          return;
        }

        const session = await client.sessions.create({
          agent: { name: config.ACCESSPILOT_AGENT_NAME },
          metadata: {
            owner_employee_id: user.id,
            owner_employee_code: user.employee_code,
            owner_role: user.role,
            radar_job_code: jobCode,
            title: `Radar Job ${jobCode}`,
          },
        });
        await fetch(`${config.backendBaseUrl}/api/v1/modules/radar/jobs/${jobCode}/dispatch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authHeader ? { Authorization: authHeader } : {}),
          },
          body: JSON.stringify({ trueforge_session_id: session.data.id }),
        });

        res.status(201).json({
          data: {
            job_code: jobCode,
            trueforge_session_id: session.data.id,
            recommended_workflow: target.recommended_workflow,
            requires_hitl_approval: true,
          },
        });
      } catch (err) {
        handleRouteError(res, err);
      }
    },
  );

  return { app, client, config };
}

const isMainModule =
  typeof import.meta?.url === 'string' &&
  Boolean(import.meta.url) &&
  Boolean(process.argv[1]) &&
  pathMatches(import.meta.url, process.argv[1]);

function pathMatches(metaUrl: string, argvPath: string): boolean {
  const normalizedUrl = decodeURIComponent(new URL(metaUrl).pathname).replace(
    /^\/([A-Za-z]:)/,
    '$1',
  );
  return (
    normalizedUrl.replace(/\\/g, '/').toLowerCase() ===
    argvPath.replace(/\\/g, '/').toLowerCase()
  );
}

if (isMainModule) {
  const cfg = loadConfig();
  const { app } = createGatewayApp(cfg);
  app.listen(cfg.GATEWAY_PORT, cfg.GATEWAY_HOST, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        service: 'accesspilot-gateway',
        message: `Listening on http://${cfg.GATEWAY_HOST}:${cfg.GATEWAY_PORT}`,
      }),
    );
  });
}
