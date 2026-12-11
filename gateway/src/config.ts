import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentFilename =
  typeof import.meta?.url === 'string' && import.meta.url
    ? fileURLToPath(import.meta.url)
    : path.resolve(process.cwd(), 'src/config.ts');
const currentDirname = path.dirname(currentFilename);
const REPO_ROOT = path.resolve(currentDirname, '../..');

dotenv.config({ path: path.join(REPO_ROOT, '.env'), quiet: true });

const EnvSchema = z.object({
  GATEWAY_HOST: z.string().trim().min(1).default('127.0.0.1'),
  GATEWAY_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  TRUEFORGE_BASE_URL: z.string().url().default('http://127.0.0.1:8790'),
  TRUEFORGE_TOKEN: z.string().trim().optional(),
  MCP_HEALTHCHECK_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('accesspilot-healthcheck'),
  MCP_HEALTHCHECK_URL: z.string().url().default('http://127.0.0.1:8792/mcp'),
  MCP_HR_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('nexora-hr-mcp'),
  MCP_HR_URL: z.string().url().default('http://127.0.0.1:8793/mcp'),
  MCP_IT_ACCESS_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('nexora-it-access-mcp'),
  MCP_IT_ACCESS_URL: z.string().url().default('http://127.0.0.1:8794/mcp'),
  MCP_TICKETING_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('nexora-ticketing-mcp'),
  MCP_TICKETING_URL: z.string().url().default('http://127.0.0.1:8795/mcp'),
  BACKEND_HOST: z.string().trim().min(1).default('127.0.0.1'),
  BACKEND_PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  ACCESSPILOT_BACKEND_URL: z.string().url().optional(),
  INTERNAL_SERVICE_TOKEN: z
    .string()
    .trim()
    .min(16)
    .default('dev-only-internal-service-token'),
  ACCESSPILOT_AGENT_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('accesspilot-helpdesk'),
  ACCESSPILOT_MODEL_FQN: z.string().trim().optional(),
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL_ID: z.string().trim().default('gemini-flash-lite-latest'),
  GEMINI_MODEL_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('gemini-flash-lite-latest'),
  LOCAL_LLM_PROVIDER_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('local-ollama'),
  LOCAL_LLM_BASE_URL: z.string().trim().optional(),
  LOCAL_LLM_MODEL_ID: z.string().trim().optional(),
  LOCAL_LLM_MODEL_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/)
    .default('local-model'),
  LOCAL_LLM_API_KEY: z.string().trim().optional(),
  APP_ENV: z.string().trim().default('development'),
  CORS_ORIGINS: z
    .string()
    .trim()
    .default('http://127.0.0.1:5173,http://localhost:5173'),
  ENABLE_FAILURE_INJECTION: z.string().trim().default('false'),
  ACCESSPILOT_COMPACTION_TRIGGER_TOKENS: z.coerce
    .number()
    .int()
    .min(500)
    .max(500000)
    .default(24000),
  ZEP_API_KEY: z.string().trim().optional(),
  ZEP_SERVER_URL: z.string().trim().optional(),
  DAYTONA_API_KEY: z.string().trim().optional(),
  DAYTONA_EXEC_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
  ACCESSPILOT_SKILLS_GIT_URL: z.string().trim().optional(),
  ACCESSPILOT_SKILLS_GIT_REF: z.string().trim().default('main'),
});

export type GatewayConfig = z.infer<typeof EnvSchema> & {
  repoRoot: string;
  backendBaseUrl: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const parsed = EnvSchema.parse(env);
  return {
    ...parsed,
    repoRoot: REPO_ROOT,
    backendBaseUrl:
      parsed.ACCESSPILOT_BACKEND_URL ??
      `http://${parsed.BACKEND_HOST}:${parsed.BACKEND_PORT}`,
  };
}
