/** `connector_status`: which connector build runs, how the launcher got it, and whether the instance offers a newer one (docs/dev/agent_bridge.md, "Distribution and updates"); always registered. */
import { fetchOffered, runningBuild, type UpdateWatch } from '../updates';
import { answer, READ_TOOL, type ToolContext } from './common';

const SOURCE_TEXT = {
  downloaded: 'launcher (downloaded now)',
  cached: 'launcher (from its cache, already current at start)',
  fallback: 'launcher (cached copy: the instance could not deliver at start)',
} as const;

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
        const build = runningBuild();
        const offered = await fetchOffered(ctx.config);
        extra.updates.note(offered);
        return {
          connector: { version: ctx.config.version, build },
          started_by: launcher ? SOURCE_TEXT[launcher.source] : 'stand-alone file (does not update itself; download the launcher in Settings)',
          offered_by_instance: offered ?? 'unknown (the instance did not answer)',
          up_to_date: offered ? !extra.updates.differs(offered) : null,
          restart_needed_to_update: offered ? extra.updates.differs(offered) : null,
          server_version: extra.serverVersion,
          launcher_protocol: launcher?.protocol,
          cache_dir: ctx.config.cacheDir,
        };
      }),
  );
}
