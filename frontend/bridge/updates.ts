/** Notices a newer connector on the instance while a session runs (docs/dev/agent_bridge.md): one manifest request at most every ten minutes, started by a tool call and never awaited by it. */
import type { BridgeConfig } from './config';
import { log } from './log';

const INTERVAL_MS = 10 * 60_000;
const TIMEOUT_MS = 5_000;

export class UpdateWatch {
  private lastCheck = 0;
  private inFlight = false;
  private newer: string | null = null;

  constructor(
    private readonly config: BridgeConfig,
    private readonly now: () => number = Date.now,
  ) {
    this.lastCheck = now();
  }

  /** The restart line once the instance serves another version, else empty; also starts a check when one is due. */
  notice(): string {
    this.poke();
    if (!this.newer) return '';
    return `Note: Examance now offers connector ${this.newer} (this one is ${this.config.version}). Ask the teacher to restart the connector to use it (Claude Code: /mcp, then reconnect "examance"; other clients: restart them).`;
  }

  private poke(): void {
    if (this.newer || this.inFlight || this.now() - this.lastCheck < INTERVAL_MS) return;
    this.inFlight = true;
    this.lastCheck = this.now();
    void this.check().finally(() => {
      this.inFlight = false;
    });
  }

  private async check(): Promise<void> {
    try {
      const res = await fetch(`${this.config.frontendUrl}/agent/manifest.json`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'Cache-Control': 'no-cache' } });
      if (!res.ok) return;
      const { version } = (await res.json()) as { version?: unknown };
      if (typeof version === 'string' && /^[0-9A-Za-z.+-]{1,64}$/.test(version) && version !== this.config.version) {
        this.newer = version;
        log(`connector ${version} is available; restart to use it.`);
      }
    } catch {
      // Offline or no manifest: try again at the next interval.
    }
  }
}
