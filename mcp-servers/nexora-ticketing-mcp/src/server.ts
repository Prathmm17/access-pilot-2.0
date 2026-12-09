import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  invokePolicyFirewallTool,
  startMcpHttpListener,
} from '../../shared/firewallClient.js';

const HOST = process.env.MCP_TICKETING_HOST ?? '127.0.0.1';
const PORT = Number(process.env.MCP_TICKETING_PORT ?? '8795');
const SERVER_NAME = 'nexora-ticketing-mcp' as const;

function createTicketingMcpServer(requestHeaders: http.IncomingHttpHeaders): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: '0.1.0',
  });

  const callFirewall = (toolName: string, args: Record<string, unknown>) =>
    invokePolicyFirewallTool({
      mcpServerName: SERVER_NAME,
      toolName,
      args,
      requestHeaders,
    });

  server.registerTool(
    'ticketing_list_my_tickets',
    {
      title: 'List My IT Helpdesk Tickets',
      description:
        'Read-only bounded list of IT tickets requested by or assigned to the authenticated caller (IT/HR/Auditor may view broader scope).',
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Maximum number of tickets to return (1-20, default 10).'),
        offset: z
          .number()
          .int()
          .min(0)
          .max(500)
          .optional()
          .describe('Pagination offset (default 0).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('ticketing_list_my_tickets', args),
  );

  server.registerTool(
    'ticketing_get_service_health',
    {
      title: 'Get Enterprise Service Health & Incidents',
      description:
        'Read-only lookup of Nexora core infrastructure health metrics and 10 most recent incidents.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => callFirewall('ticketing_get_service_health', {}),
  );

  server.registerTool(
    'ticketing_create_ticket',
    {
      title: 'Create IT Helpdesk Ticket',
      description:
        'Create a new IT or HR operations ticket owned by the authenticated caller. Critical priority is restricted to manager/hr_admin/it_admin.',
      inputSchema: {
        category: z
          .enum(['access', 'hardware', 'vpn_network', 'mfa_sso', 'software', 'hr_ops'])
          .describe('Ticket support category.'),
        priority: z
          .enum(['low', 'medium', 'high', 'critical'])
          .default('medium')
          .describe('Requested priority level.'),
        title: z
          .string()
          .trim()
          .min(4)
          .max(200)
          .describe('Short descriptive summary of the issue.'),
        description: z
          .string()
          .trim()
          .min(5)
          .max(2000)
          .describe('Detailed description of symptoms and context.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('ticketing_create_ticket', args),
  );

  server.registerTool(
    'ticketing_update_ticket',
    {
      title: 'Update or Close IT Ticket (Requires HITL Approval)',
      description:
        'Update status, priority, or assignee of an existing IT ticket. Enforces ownership/RBAC and requires IT admin human approval.',
      inputSchema: {
        ticket_id: z
          .string()
          .trim()
          .min(3)
          .max(64)
          .describe('UUID of the IT ticket to update.'),
        status: z
          .enum(['open', 'in_progress', 'pending_approval', 'resolved', 'closed'])
          .optional(),
        priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
        assignee_id: z.string().trim().min(3).max(64).optional(),
        note: z
          .string()
          .trim()
          .min(2)
          .max(500)
          .describe('Worklog note recorded in immutable ticket history.'),
        expected_version: z
          .number()
          .int()
          .min(1)
          .describe('Optimistic concurrency version of the ticket.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('ticketing_update_ticket', args),
  );

  server.registerTool(
    'ticketing_update_service_health',
    {
      title: 'Update Service Health Status (IT Admin + HITL)',
      description:
        'Update operational status and latency for a monitored Nexora service. Restricted to it_admin and requires peer human approval.',
      inputSchema: {
        service_name: z
          .string()
          .trim()
          .min(2)
          .max(80)
          .describe('Exact service identifier (e.g. okta-sso, corp-vpn).'),
        status: z.enum(['healthy', 'degraded', 'outage']),
        latency_ms: z.number().int().min(1).max(60000),
        expected_version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('ticketing_update_service_health', args),
  );

  server.registerTool(
    'ticketing_get_incident_details',
    {
      title: 'Get Correlated Incident Tickets, Logs, Health & Policy',
      description:
        'Read-only multi-source investigation payload combining bounded open tickets, worklogs, service health metrics, incident logs, and POL-IT-INCIDENT runbook.',
      inputSchema: {
        ticket_limit: z.number().int().min(1).max(20).optional(),
        ticket_offset: z.number().int().min(0).max(500).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('ticketing_get_incident_details', args),
  );

  server.registerTool(
    'radar_scan_and_list_findings',
    {
      title: 'Problem Radar Risk Detection Scan & Listing',
      description:
        'Run or inspect Problem Radar findings across expiring permissions, inactive users with active access, upcoming onboarding, and repeated IT complaints (deduplicated; never bypasses HITL).',
      inputSchema: {
        run_scan: z.boolean().optional().default(true),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('radar_scan_and_list_findings', args),
  );

  server.registerTool(
    'incident_correlate_root_cause',
    {
      title: 'RootCause Intelligence Multi-Source Correlation',
      description:
        'Correlate tickets, ticket timestamps, affected services, error signatures, and health telemetry to separate confirmed causes from ranked hypotheses without auto-closing tickets.',
      inputSchema: {
        focus_service: z.string().trim().min(2).max(80).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('incident_correlate_root_cause', args),
  );

  return server;
}

startMcpHttpListener({
  serviceName: SERVER_NAME,
  host: HOST,
  port: PORT,
  onMcpPost: async (req, res, body) => {
    const mcpServer = createTicketingMcpServer(req.headers);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close();
      void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, body);
  },
});
