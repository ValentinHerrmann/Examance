/** `connector_status`: which connector build runs, how the launcher got it, and whether the instance offers a newer one (docs/dev/agent_bridge.md, "Distribution and updates"); always registered. */
import { connectorFile, fetchOffered, runningBuild, type UpdateWatch } from '../updates';
import { answer, READ_TOOL, type ToolContext } from './common';

const SOURCE_TEXT: Record<string, string> = {
  downloaded: 'launcher (downloaded now)',
  cached: 'launcher (from its cache, already current at start)',
  fallback: 'launcher (cached copy: the instance could not deliver at start)',
};

/** How this copy was started; an older launcher reports no source, a stand-alone file none at all. */
function startedBy(): string {
  const launcher = globalThis.__EXAMANCE_LAUNCHER__;
  if (!launcher) return 'stand-alone file (never updates itself; download the connector again in Settings and point the AI client at that file)';
  return SOURCE_TEXT[launcher.source ?? ''] ?? 'launcher (an older launcher; it does not report how it got this copy)';
}

export function registerStatusTool(ctx: ToolContext, extra: { updates: UpdateWatch; serverVersion: string }): void {
  ctx.server.registerTool(
    'connector_status',
    {
      title: 'Connector status',
      description: 'Which Examance connector version and build runs, whether the launcher updated it, and whether the instance offers a newer one. Call it when the teacher asks if the connector is up to date.',
      inputSchema: {},
      ...READ_TOOL,
    },
    () =>
      answer(ctx, 'connector_status', async () => {
        const launcher = globalThis.__EXAMANCE_LAUNCHER__;
        const offered = await fetchOffered(ctx.config);
        extra.updates.note(offered);
        const differs = offered ? extra.updates.differs(offered) : null;
        let howToUpdate = differs ? 'restart the connector (Claude Code: /mcp, then reconnect "examance")' : 'nothing to do';
        if (differs && !launcher) howToUpdate = 'download the connector again in Settings; a stand-alone file never updates';
        if (differs === null) howToUpdate = 'unknown: the instance did not answer';
        return {
          connector: { version: ctx.config.version, build: runningBuild() ?? 'unknown' },
          started_by: startedBy(),
          offered_by_instance: offered ?? 'unknown (the instance did not answer)',
          up_to_date: differs === null ? 'unknown' : !differs,
          how_to_update: howToUpdate,
          server_version: extra.serverVersion,
          launcher_protocol: launcher?.protocol ?? 'none',
          connector_file: connectorFile(),
          cache_dir: ctx.config.cacheDir,
        };
      }),
  );
}
