/** What every tool module gets, and the one wrapper that turns a handler's result or error into an MCP tool answer. */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Api } from '../api';
import type { BridgeConfig } from '../config';

export interface ToolContext {
  server: McpServer;
  api: Api;
  config: BridgeConfig;
  /** Effective scopes from `/agent/whoami`; a tool is registered only when its scope holds. */
  scopes: ReadonlySet<string>;
  /** A line put in front of every answer, e.g. that the connector is outdated; empty when none. */
  notice: string;
}

type Answer = { content: { type: 'text'; text: string }[]; isError?: boolean };

/** JSON for the agent, errors as `isError` answers (never a crash of the bridge). */
export function answer(ctx: ToolContext, run: () => Promise<unknown>): Promise<Answer> {
  const prefix = ctx.notice ? `${ctx.notice}\n` : '';
  return run().then(
    (value) => ({ content: [{ type: 'text', text: prefix + (typeof value === 'string' ? value : JSON.stringify(value, null, 2)) }] }),
    (err: unknown) => ({ content: [{ type: 'text', text: prefix + (err instanceof Error ? err.message : String(err)) }], isError: true }),
  );
}

export const has = (ctx: ToolContext, scope: string) => ctx.scopes.has(scope);

/** A path segment from a model-given id: ids are UUIDs, and nothing else may reach the URL. */
export function idPart(id: string): string {
  if (!/^[0-9a-fA-F-]{8,64}$/.test(id)) throw new Error(`Not a valid id: ${id}`);
  return encodeURIComponent(id);
}
