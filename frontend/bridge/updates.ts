/** Which connector build runs and which one the instance offers (docs/dev/agent_bridge.md): the restart notice (one manifest request at most every ten minutes, started by a tool call and never awaited) and `connector_status`. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BridgeConfig } from './config';
import { buildId, sha256Hex } from './launcherCore';
import { log } from './log';

const INTERVAL_MS = 10 * 60_000;
const TIMEOUT_MS = 5_000;

export interface Offered {
  version: string;
  build: string;
}

/** The running connector file (under the launcher, its cached `connector.mjs`). */
export const connectorFile = (): string => fileURLToPath(import.meta.url);

/** The running build, always from the file itself: older launchers hand over no build (owner hit an endless "update available" with one). */
export function runningBuild(): string | null {
  try {
    return buildId(sha256Hex(fs.readFileSync(connectorFile())));
  } catch {
    return null;
  }
}

/** The connector the instance offers now, or null when it cannot be read (offline, no manifest). */
export async function fetchOffered(config: BridgeConfig): Promise<Offered | null> {
  try {
    const res = await fetch(`${config.frontendUrl}/agent/manifest.json`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) return null;
    const { version, sha256 } = (await res.json()) as { version?: unknown; sha256?: unknown };
    if (typeof version !== 'string' || !/^[0-9A-Za-z.+-]{1,64}$/.test(version) || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null;
    return { version, build: buildId(sha256) };
  } catch {
    return null;
  }
}

export class UpdateWatch {
  private lastCheck = 0;
  private inFlight = false;
  private newer: Offered | null = null;

  constructor(
    private readonly config: BridgeConfig,
    private readonly now: () => number = Date.now,
    private readonly build: string | null = runningBuild(),
  ) {
    this.lastCheck = now();
  }

  /** True when *offered* is another build than the running one (a preview rebuild keeps its version, so builds are compared too). */
  differs(offered: Offered): boolean {
    return offered.version !== this.config.version || (this.build !== null && offered.build !== this.build);
  }

  /** Records a fresh look at the instance (also from `connector_status`). */
  note(offered: Offered | null): void {
    if (!offered || !this.differs(offered) || this.newer) return;
    this.newer = offered;
    log(`connector ${offered.version} (build ${offered.build}) is available; restart to use it.`);
  }

  /** The restart line once the instance serves another build, else empty; also starts a check when one is due. */
  notice(): string {
    this.poke();
    if (!this.newer) return '';
    return `Note: Examance now offers connector ${this.newer.version} (build ${this.newer.build}; this one is ${this.config.version}${this.build ? `, build ${this.build}` : ''}). Ask the teacher to restart the connector to use it (Claude Code: /mcp, then reconnect "examance"; other clients: restart them).`;
  }

  private poke(): void {
    if (this.newer || this.inFlight || this.now() - this.lastCheck < INTERVAL_MS) return;
    this.inFlight = true;
    this.lastCheck = this.now();
    void fetchOffered(this.config)
      .then((offered) => this.note(offered))
      .finally(() => {
        this.inFlight = false;
      });
  }
}
