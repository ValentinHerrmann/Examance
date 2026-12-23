/** What every tool module gets, and the one wrapper that turns a handler's result or error into an MCP tool answer. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Api } from '../api';
import type { BridgeConfig } from '../config';
import { log } from '../log';
import type { RetentionWindow } from '#lib/exam/retention';
import { errorText } from '#lib/utils/errorText';

export interface ToolContext {
  server: McpServer;
  api: Api;
  config: BridgeConfig;
  /** Effective scopes from `/agent/whoami`; a tool is registered only when its scope holds. */
  scopes: ReadonlySet<string>;
  /** The account's results mode from `/agent/whoami` (`all-server`, `hybrid` or null before the first choice). */
  storageMode: string | null;
  /** The server's retention window from `/agent/whoami`, read once per session (`/user/capabilities` is closed to tokens); the built-in one when absent. */
  retentionWindow?: RetentionWindow;
  /** The line put in front of every answer (outdated, or a newer connector to restart into); empty when none. */
  notice: () => string;
}

/** Why a student tool cannot run although the token asked for its scope (hybrid mode, switch off), or null when it may. */
export function studentScopeBlocked(ctx: Pick<ToolContext, 'scopes' | 'storageMode'>, scope: string): string | null {
  if (ctx.scopes.has(scope)) return null;
  if (ctx.storageMode === 'hybrid') return 'Results are stored only in your browser (hybrid mode), so this connector cannot reach them. Switch the account to "all-server" in Settings to use student tools.';
  return 'This permission is not in effect right now: an admin has not allowed agent access to student data, or the account does not keep results on the server.';
}

type Answer = { content: { type: 'text'; text: string }[]; isError?: boolean };

/** Other teachers' e-mail addresses (`shared_by_email`, `counterpart_email`, `forked_from_email`): the app shows them, an agent never gets them. */
const isEmailField = (key: string) => key === 'email' || key.endsWith('_email');

/** Compact JSON without empty fields (every token the model reads costs time) and without e-mail fields. */
function compact(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, (key, v: unknown) => (v === null || v === '' || isEmailField(key) ? undefined : v));
}

/** JSON for the agent, errors as `isError` answers (never a crash of the bridge); logs the call's duration and request count to stderr. */
export async function answer(ctx: ToolContext, tool: string, run: () => Promise<unknown>): Promise<Answer> {
  const notice = ctx.notice();
  const prefix = notice ? `${notice}\n` : '';
  const started = performance.now();
  const before = ctx.api.requests;
  const timing = (outcome: string) => log(`${tool} ${Math.round(performance.now() - started)} ms, ${ctx.api.requests - before} request(s)${outcome}`);
  try {
    const text = prefix + compact(await run());
    timing('');
    return { content: [{ type: 'text', text }] };
  } catch (err: unknown) {
    timing(', failed');
    return { content: [{ type: 'text', text: prefix + (errorText(err)) }], isError: true };
  }
}

export const has = (ctx: ToolContext, scope: string) => ctx.scopes.has(scope);

/** Read-only tools load upfront in Claude Code (no tool-search turn before the first question); every other tool stays deferred. */
export const READ_TOOL = { annotations: { readOnlyHint: true }, _meta: { 'anthropic/alwaysLoad': true } } as const;

/** For tools that write local files, but never over an existing one of the teacher's. */
export const WRITES_NEW_FILES = { readOnlyHint: false, destructiveHint: false } as const;

/** A path segment from a model-given id: ids are UUIDs, and nothing else may reach the URL. */
export function idPart(id: string): string {
  if (!/^[0-9a-fA-F-]{8,64}$/.test(id)) throw new Error(`Not a valid id: ${id}`);
  return encodeURIComponent(id);
}

/** Only the given fields, for a PATCH-like body; throws when nothing is left. */
export function changesOf(changes: Record<string, unknown>): Record<string, unknown> {
  const body = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  if (Object.keys(body).length === 0) throw new Error('Nothing to change.');
  return body;
}
