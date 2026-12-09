import fs from 'node:fs/promises';
import path from 'node:path';
import {
  TrueForge,
  TrueForgeApi,
  TrueForgeError,
  TrueForgeTimeoutError,
} from '@truefoundry/trueforge-sdk';
import type { GatewayConfig } from './config.js';
import { GatewayAuthError } from './firewallBridge.js';

export interface SafeErrorPayload {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export interface McpServerRegistrationReport {
  name: string;
  url: string;
  tools: string[];
}

export interface BootstrapReport {
  trueforge_reachable: boolean;
  auth_mode?: string;
  capabilities?: TrueForgeApi.CapabilitiesData;
  mcp_servers: McpServerRegistrationReport[];
  model_provider: {
    configured: boolean;
    provider?: string;
    model_fqn?: string;
    reason?: string;
  };
  memory_provider: {
    configured: boolean;
    enabled_for_agent: boolean;
    provider?: string;
    status: 'ACTIVE' | 'BLOCKED';
    reason?: string;
  };
  sandbox_provider: {
    configured: boolean;
    enabled_for_agent: boolean;
    provider?: string;
    host_platform: string;
    status: 'ACTIVE' | 'BLOCKED';
    reason?: string;
  };
  skills: {
    repo_skill_files: string[];
    registered_in_trueforge: string[];
    attached_to_agent: string[];
    status: 'ACTIVE' | 'REGISTERED_NOT_MOUNTED' | 'BLOCKED_NO_SANDBOX';
    reason?: string;
  };
  context_engineering: {
    compaction_enabled: boolean;
    compaction_trigger_tokens: number;
    large_tool_response_enabled: boolean;
    deferred_mcp_servers: string[];
    preloaded_tools_count: number;
    total_enabled_tools_count: number;
  };
  agent: {
    configured: boolean;
    id?: string;
    name: string;
    model_fqn?: string;
    reason?: string;
  };
  specialist_agents: Array<{
    configured: boolean;
    id?: string;
    name: string;
    model_fqn?: string;
  }>;
}

interface AgentConfigFile {
  name: string;
  description: string;
  manifest: TrueForgeApi.AgentSpec;
}

export function createTrueForgeClient(config: GatewayConfig): TrueForge {
  return new TrueForge({
    baseUrl: config.TRUEFORGE_BASE_URL,
    ...(config.TRUEFORGE_TOKEN ? { token: config.TRUEFORGE_TOKEN } : {}),
    timeoutInSeconds: 600,
  });
}

export function formatTrueForgeError(err: unknown): SafeErrorPayload {
  if (err instanceof GatewayAuthError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
    };
  }
  if (err instanceof TrueForgeTimeoutError) {
    return {
      status: 504,
      code: 'TRUEFORGE_TIMEOUT',
      message: 'TrueForge request timed out.',
    };
  }
  if (err instanceof TrueForgeError) {
    if (err.statusCode === undefined) {
      return {
        status: 503,
        code: 'TRUEFORGE_UNAVAILABLE',
        message: 'TrueForge runtime is unreachable.',
      };
    }
    return {
      status: err.statusCode,
      code: 'TRUEFORGE_API_ERROR',
      message: err.message || 'TrueForge API error.',
      details: err.body,
    };
  }
  if (err instanceof Error) {
    const msg = err.message || '';
    const causeCode =
      typeof (err as { cause?: { code?: unknown } }).cause?.code === 'string'
        ? (err as { cause?: { code?: string } }).cause?.code
        : '';
    if (
      causeCode === 'ECONNREFUSED' ||
      msg.includes('ECONNREFUSED') ||
      msg.includes('fetch failed') ||
      msg.includes('Failed to connect')
    ) {
      return {
        status: 503,
        code: 'TRUEFORGE_UNAVAILABLE',
        message: 'TrueForge runtime is unreachable.',
      };
    }
    return {
      status: 500,
      code: 'GATEWAY_ERROR',
      message: err.message,
    };
  }
  return {
    status: 500,
    code: 'UNKNOWN_ERROR',
    message: 'Unexpected gateway failure.',
  };
}

export async function ensureNexoraMcpServers(
  client: TrueForge,
  config: GatewayConfig,
): Promise<McpServerRegistrationReport[]> {
  const definitions = [
    {
      name: config.MCP_HR_NAME,
      url: config.MCP_HR_URL,
      description: 'Nexora HR & employee directory MCP server (Policy Firewall backed)',
    },
    {
      name: config.MCP_IT_ACCESS_NAME,
      url: config.MCP_IT_ACCESS_URL,
      description: 'Nexora IT access & provisioning MCP server (Policy Firewall backed)',
    },
    {
      name: config.MCP_TICKETING_NAME,
      url: config.MCP_TICKETING_URL,
      description: 'Nexora IT ticketing & service health MCP server (Policy Firewall backed)',
    },
  ];

  const reports: McpServerRegistrationReport[] = [];
  for (const def of definitions) {
    await client.settings.mcpServers.createOrUpdate({
      manifest: {
        type: 'remote',
        name: def.name,
        url: def.url,
        description: def.description,
      },
    });
    const toolsResponse = await client.mcpServers.listTools(def.name);
    const tools = toolsResponse.data
      .map((t) => (typeof t.name === 'string' ? t.name : ''))
      .filter((name) => name.length > 0);
    reports.push({
      name: def.name,
      url: def.url,
      tools,
    });
  }
  return reports;
}

export async function ensureModelProvider(
  client: TrueForge,
  config: GatewayConfig,
): Promise<BootstrapReport['model_provider']> {
  if (config.GEMINI_API_KEY && config.GEMINI_API_KEY.length > 0) {
    const geminiModels = [
      {
        modelId: config.GEMINI_MODEL_ID,
        name: config.GEMINI_MODEL_NAME,
        properties: {
          contextLength: 1048576,
          maxOutputTokens: 65536,
        },
      },
    ];
    if (config.GEMINI_MODEL_NAME !== 'gemini-flash-lite-latest') {
      geminiModels.push({
        modelId: 'gemini-flash-lite-latest',
        name: 'gemini-flash-lite-latest',
        properties: {
          contextLength: 1048576,
          maxOutputTokens: 65536,
        },
      });
    }
    await client.settings.modelProviders.createOrUpdate({
      manifest: {
        type: 'google-gemini',
        auth: { apiKey: config.GEMINI_API_KEY },
        models: geminiModels,
      },
    });
    const modelFqn =
      config.ACCESSPILOT_MODEL_FQN || `google-gemini/${config.GEMINI_MODEL_NAME}`;
    return {
      configured: true,
      provider: 'google-gemini',
      model_fqn: modelFqn,
    };
  }

  if (config.LOCAL_LLM_BASE_URL && config.LOCAL_LLM_MODEL_ID) {
    await client.settings.modelProviders.createOrUpdate({
      manifest: {
        type: 'custom',
        name: config.LOCAL_LLM_PROVIDER_NAME,
        baseUrl: config.LOCAL_LLM_BASE_URL,
        ...(config.LOCAL_LLM_API_KEY
          ? { auth: { apiKey: config.LOCAL_LLM_API_KEY } }
          : {}),
        models: [
          {
            modelId: config.LOCAL_LLM_MODEL_ID,
            name: config.LOCAL_LLM_MODEL_NAME,
            properties: {
              contextLength: 32768,
              maxOutputTokens: 4096,
            },
          },
        ],
      },
    });
    const modelFqn =
      config.ACCESSPILOT_MODEL_FQN ||
      `${config.LOCAL_LLM_PROVIDER_NAME}/${config.LOCAL_LLM_MODEL_NAME}`;
    return {
      configured: true,
      provider: config.LOCAL_LLM_PROVIDER_NAME,
      model_fqn: modelFqn,
    };
  }

  // Check if a model is already configured in TrueForge Settings -> Models
  const existingModels = await client.models.list();
  if (existingModels.data.length > 0) {
    const preferred = config.ACCESSPILOT_MODEL_FQN
      ? existingModels.data.find((m) => m.name === config.ACCESSPILOT_MODEL_FQN)
      : existingModels.data[0];
    if (preferred) {
      return {
        configured: true,
        provider: preferred.name.split('/')[0],
        model_fqn: preferred.name,
      };
    }
  }

  return {
    configured: false,
    reason:
      'No LLM provider configured. Set GEMINI_API_KEY (free tier) or LOCAL_LLM_BASE_URL + LOCAL_LLM_MODEL_ID in .env, or configure a provider in TrueForge Settings -> Models.',
  };
}

async function loadAgentConfigFile(filePath: string): Promise<AgentConfigFile> {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw) as AgentConfigFile;
}

export async function loadDefaultAgentConfig(
  config: GatewayConfig,
): Promise<AgentConfigFile> {
  return loadAgentConfigFile(
    path.join(config.repoRoot, 'agent-config', 'accesspilot-agent.json'),
  );
}

async function upsertTrueForgeAgent(
  client: TrueForge,
  agentName: string,
  description: string,
  manifest: TrueForgeApi.AgentSpec,
): Promise<{ id: string; name: string }> {
  const page = await client.agents.list({ agentName });
  let existing: TrueForgeApi.Agent | undefined;
  for await (const item of page) {
    if (item.name === agentName) {
      existing = item;
      break;
    }
  }
  if (existing) {
    const updated = await client.agents.update(existing.id, {
      description,
      manifest,
    });
    return { id: updated.data.id, name: updated.data.name };
  }
  const created = await client.agents.create({
    name: agentName,
    description,
    manifest,
  });
  return { id: created.data.id, name: created.data.name };
}

export async function ensureMemoryProvider(
  client: TrueForge,
  config: GatewayConfig,
): Promise<BootstrapReport['memory_provider']> {
  if (config.ZEP_API_KEY && config.ZEP_API_KEY.length > 0) {
    await client.settings.memoryProviders.createOrUpdate({
      manifest: {
        type: 'zep',
        auth: { apiKey: config.ZEP_API_KEY },
        ...(config.ZEP_SERVER_URL ? { serverUrl: config.ZEP_SERVER_URL } : {}),
      },
    });
    const caps = await client.server.getCapabilities();
    const memEnabled = caps.data.memory?.enabled === true;
    return {
      configured: true,
      enabled_for_agent: memEnabled,
      provider: 'zep',
      status: memEnabled ? 'ACTIVE' : 'BLOCKED',
      ...(memEnabled ? {} : { reason: caps.data.memory?.reason ?? 'Memory disabled by tenant configuration.' }),
    };
  }
  try {
    const existing = await client.settings.memoryProviders.get();
    const caps = await client.server.getCapabilities();
    const memEnabled = caps.data.memory?.enabled === true;
    return {
      configured: true,
      enabled_for_agent: memEnabled,
      provider: existing.data.manifest.type,
      status: memEnabled ? 'ACTIVE' : 'BLOCKED',
      ...(memEnabled ? {} : { reason: caps.data.memory?.reason ?? 'Memory disabled for tenant.' }),
    };
  } catch (err) {
    if (err instanceof TrueForgeError && err.statusCode === 404) {
      return {
        configured: false,
        enabled_for_agent: false,
        status: 'BLOCKED',
        reason:
          'No Zep memory provider configured (ZEP_API_KEY not set in .env; TrueForge v0.188.0 supports Zep only).',
      };
    }
    throw err;
  }
}

export async function ensureSandboxProvider(
  client: TrueForge,
  config: GatewayConfig,
): Promise<BootstrapReport['sandbox_provider']> {
  const hostPlatform = process.platform;
  if (config.DAYTONA_API_KEY && config.DAYTONA_API_KEY.length > 0) {
    await client.settings.sandboxProviders.createOrUpdate({
      manifest: {
        type: 'daytona',
        auth: { apiKey: config.DAYTONA_API_KEY },
        execTimeoutMs: config.DAYTONA_EXEC_TIMEOUT_MS,
        autoStopIntervalInMinutes: 5,
        autoArchiveIntervalInMinutes: 60,
        autoDeleteIntervalInMinutes: 7200,
      },
    });
    const caps = await client.server.getCapabilities();
    const enabled = caps.data.sandbox.enabled;
    return {
      configured: true,
      enabled_for_agent: enabled,
      provider: 'daytona',
      host_platform: hostPlatform,
      status: enabled ? 'ACTIVE' : 'BLOCKED',
      ...(enabled ? {} : { reason: 'Daytona provider saved but sandbox capability remains disabled.' }),
    };
  }
  const caps = await client.server.getCapabilities();
  if (caps.data.sandbox.enabled) {
    return {
      configured: true,
      enabled_for_agent: true,
      provider: 'local-or-existing',
      host_platform: hostPlatform,
      status: 'ACTIVE',
    };
  }
  return {
    configured: false,
    enabled_for_agent: false,
    host_platform: hostPlatform,
    status: 'BLOCKED',
    reason:
      hostPlatform === 'win32'
        ? 'No DAYTONA_API_KEY configured and TrueForge LocalSandboxProvider supports macOS/Linux only (win32 detected).'
        : 'No Daytona or local sandbox provider configured (DAYTONA_API_KEY not set).',
  };
}

interface ParsedRepoSkill {
  name: string;
  description: string;
  relPath: string;
}

async function discoverRepoSkills(repoRoot: string): Promise<ParsedRepoSkill[]> {
  const skillsDir = path.join(repoRoot, 'skills');
  const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(() => []);
  const found: ParsedRepoSkill[] = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const skillMdPath = path.join(skillsDir, ent.name, 'SKILL.md');
    try {
      const content = await fs.readFile(skillMdPath, 'utf8');
      const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
      const fm = fmMatch?.[1] ?? '';
      const nameMatch = /^name:\s*(.+)$/m.exec(fm);
      const descMatch = /^description:\s*(.+)$/m.exec(fm);
      const name = (nameMatch?.[1] ?? ent.name).trim().replace(/^["']|["']$/g, '');
      const description = (descMatch?.[1] ?? `AccessPilot ${name} workflow skill.`)
        .trim()
        .replace(/^["']|["']$/g, '');
      found.push({ name, description, relPath: `skills/${ent.name}` });
    } catch {
      // Skip directories without SKILL.md
    }
  }
  found.sort((a, b) => a.name.localeCompare(b.name));
  return found;
}

export async function ensureSkillsRegistration(
  client: TrueForge,
  config: GatewayConfig,
  capabilities: TrueForgeApi.CapabilitiesData,
): Promise<BootstrapReport['skills']> {
  const repoSkills = await discoverRepoSkills(config.repoRoot);
  const repoSkillNames = repoSkills.map((s) => s.name);

  if (config.ACCESSPILOT_SKILLS_GIT_URL && config.ACCESSPILOT_SKILLS_GIT_URL.length > 0) {
    for (const sk of repoSkills) {
      await client.settings.skills.createOrUpdate({
        manifest: {
          type: 'git',
          name: sk.name,
          url: config.ACCESSPILOT_SKILLS_GIT_URL,
          path: sk.relPath,
          ref: config.ACCESSPILOT_SKILLS_GIT_REF,
          description: sk.description,
        },
      });
    }
  }

  const configuredResp = await client.settings.skills.list();
  const registeredNames = configuredResp.data
    .map((s) => s.name)
    .filter((n) => repoSkillNames.includes(n));

  if (capabilities.skill.enabled) {
    return {
      repo_skill_files: repoSkillNames,
      registered_in_trueforge: registeredNames,
      attached_to_agent: registeredNames,
      status: 'ACTIVE',
    };
  }

  return {
    repo_skill_files: repoSkillNames,
    registered_in_trueforge: registeredNames,
    attached_to_agent: [],
    status: registeredNames.length > 0 ? 'REGISTERED_NOT_MOUNTED' : 'BLOCKED_NO_SANDBOX',
    reason:
      capabilities.skill.reason ??
      'TrueForge v0.188.0 requires an enabled sandbox (Daytona or macOS/Linux local sandbox) to mount skills onto agents.',
  };
}

export async function ensureAccessPilotAgent(
  client: TrueForge,
  config: GatewayConfig,
  modelFqn?: string,
  options?: {
    enableMemory?: boolean;
    enableSandbox?: boolean;
    attachedSkills?: string[];
  },
): Promise<{
  agent: BootstrapReport['agent'];
  context_engineering: BootstrapReport['context_engineering'];
}> {
  const baseSpec = await loadDefaultAgentConfig(config);
  const mcpServers = baseSpec.manifest.mcpServers ?? [];
  const deferredServers = mcpServers
    .filter((s) => s.preload === false)
    .map((s) => s.name);
  const preloadedToolsCount = mcpServers.reduce(
    (acc, s) => acc + (s.preloadTools?.length ?? 0),
    0,
  );
  const totalEnabledCount = mcpServers.reduce(
    (acc, s) => acc + (s.enableTools?.length ?? 0),
    0,
  );
  const compactionTokens = config.ACCESSPILOT_COMPACTION_TRIGGER_TOKENS;
  const context_engineering: BootstrapReport['context_engineering'] = {
    compaction_enabled: baseSpec.manifest.config?.contextManagement?.compaction?.enabled ?? true,
    compaction_trigger_tokens: compactionTokens,
    large_tool_response_enabled:
      baseSpec.manifest.config?.contextManagement?.largeToolResponse?.enabled ?? true,
    deferred_mcp_servers: deferredServers,
    preloaded_tools_count: preloadedToolsCount,
    total_enabled_tools_count: totalEnabledCount,
  };

  if (!modelFqn) {
    return {
      agent: {
        configured: false,
        name: config.ACCESSPILOT_AGENT_NAME,
        reason:
          'Cannot create/update TrueForge agent until a supported model provider is configured.',
      },
      context_engineering,
    };
  }

  const manifest: TrueForgeApi.AgentSpec = {
    ...baseSpec.manifest,
    model: {
      type: 'fixed',
      name: modelFqn,
    },
    ...(options?.attachedSkills && options.attachedSkills.length > 0
      ? {
          skills: options.attachedSkills.map((name) => ({ name, preload: false })),
        }
      : {}),
    config: {
      ...baseSpec.manifest.config,
      contextManagement: {
        compaction: {
          enabled: true,
          trigger: { type: 'input_tokens', value: compactionTokens },
        },
        largeToolResponse: {
          enabled:
            baseSpec.manifest.config?.contextManagement?.largeToolResponse?.enabled ?? true,
        },
      },
      memory: { enabled: options?.enableMemory === true },
      sandbox: {
        enabled: options?.enableSandbox === true,
        fileDownloads: baseSpec.manifest.config?.sandbox?.fileDownloads ?? true,
      },
    },
  };

  const saved = await upsertTrueForgeAgent(
    client,
    config.ACCESSPILOT_AGENT_NAME,
    baseSpec.description,
    manifest,
  );
  return {
    agent: {
      configured: true,
      id: saved.id,
      name: saved.name,
      model_fqn: modelFqn,
    },
    context_engineering,
  };
}

export async function ensureSpecialistAgents(
  client: TrueForge,
  config: GatewayConfig,
  modelFqn?: string,
): Promise<BootstrapReport['specialist_agents']> {
  if (!modelFqn) return [];
  const specialistFiles = [
    'identity-agent.json',
    'guardian-agent.json',
    'resolution-agent.json',
    'incident-agent.json',
  ];
  const results: BootstrapReport['specialist_agents'] = [];
  for (const file of specialistFiles) {
    const specFile = await loadAgentConfigFile(
      path.join(config.repoRoot, 'agent-config', 'specialists', file),
    );
    const manifest: TrueForgeApi.AgentSpec = {
      ...specFile.manifest,
      model: { type: 'fixed', name: modelFqn },
    };
    const saved = await upsertTrueForgeAgent(
      client,
      specFile.name,
      specFile.description,
      manifest,
    );
    results.push({
      configured: true,
      id: saved.id,
      name: saved.name,
      model_fqn: modelFqn,
    });
  }
  return results;
}

export async function bootstrapTrueForge(
  client: TrueForge,
  config: GatewayConfig,
): Promise<BootstrapReport> {
  const me = await client.auth.me();
  const mcpServers = await ensureNexoraMcpServers(client, config);
  const modelProvider = await ensureModelProvider(client, config);
  const memoryProvider = await ensureMemoryProvider(client, config);
  const sandboxProvider = await ensureSandboxProvider(client, config);
  const capsResp = await client.server.getCapabilities();
  const capabilities = capsResp.data;
  const skills = await ensureSkillsRegistration(client, config, capabilities);

  const { agent, context_engineering } = await ensureAccessPilotAgent(
    client,
    config,
    modelProvider.model_fqn,
    {
      enableMemory: memoryProvider.enabled_for_agent,
      enableSandbox: sandboxProvider.enabled_for_agent,
      attachedSkills: skills.attached_to_agent,
    },
  );
  const specialistAgents = await ensureSpecialistAgents(
    client,
    config,
    modelProvider.model_fqn,
  );

  return {
    trueforge_reachable: true,
    auth_mode: me.data.type,
    capabilities,
    mcp_servers: mcpServers,
    model_provider: modelProvider,
    memory_provider: memoryProvider,
    sandbox_provider: sandboxProvider,
    skills,
    context_engineering,
    agent,
    specialist_agents: specialistAgents,
  };
}
