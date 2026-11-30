/** The bridge's settings from its environment and arguments (docs/dev/agent_bridge.md). The token is never logged; only its server part is ever sent. */
import os from 'node:os';
import path from 'node:path';

export interface BridgeConfig {
  version: string;
  /** Origin of the Examance frontend: the engine files are served there. */
  frontendUrl: string;
  /** Origin of the API (`https://api.<host>` unless set). */
  apiUrl: string;
  /** `exa_<id>.<secret>`: the only part the server sees. */
  token: string;
  /** The key part of a student-data token (base64url); in memory only, opens the token's `agent` key copy (`keys.ts`). */
  keySecret: string | null;
  cacheDir: string;
  allowStudentData: boolean;
}

export class ConfigError extends Error {}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const TOKEN_RE = /^(exa_[0-9a-f]{32}\.[A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]{43}))?$/;

export function origin(name: string, value: string | undefined): string {
  if (!value) throw new ConfigError(`${name} is not set. Copy the command from Examance → Settings → AI agents (MCP).`);
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && !LOOPBACK.has(url.hostname)) throw new ConfigError(`${name} must use https://.`);
    return url.origin;
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    throw new ConfigError(`${name} is not a valid URL.`);
  }
}

/** Same rule as the app (`lib/api/origin.ts`): a loopback frontend serves its own `/api`, otherwise `api.` + its host. */
function defaultApi(frontend: string): string {
  const url = new URL(frontend);
  return LOOPBACK.has(url.hostname) ? frontend : `${url.protocol}//api.${url.host}`;
}

/** The per-user cache root: `EXAMANCE_CACHE_DIR`, else XDG / %LOCALAPPDATA% / ~/.cache. */
export function cacheRoot(env: NodeJS.ProcessEnv): string {
  if (env.EXAMANCE_CACHE_DIR) return path.resolve(env.EXAMANCE_CACHE_DIR);
  if (process.platform === 'win32' && env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'examance-mcp');
  return path.join(env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'examance-mcp');
}

export function readConfig(env: NodeJS.ProcessEnv, argv: readonly string[], version: string): BridgeConfig {
  const frontendUrl = origin('EXAMANCE_URL', env.EXAMANCE_URL);
  const apiUrl = env.EXAMANCE_API_URL ? origin('EXAMANCE_API_URL', env.EXAMANCE_API_URL) : defaultApi(frontendUrl);
  const match = TOKEN_RE.exec((env.EXAMANCE_TOKEN ?? '').trim());
  if (!match) throw new ConfigError('EXAMANCE_TOKEN is missing or malformed. Create a token in Examance → Settings → AI agents (MCP).');
  return {
    version,
    frontendUrl,
    apiUrl,
    token: match[1],
    keySecret: match[2] ?? null,
    cacheDir: path.join(cacheRoot(env), version),
    allowStudentData: argv.includes('--allow-student-data'),
  };
}
