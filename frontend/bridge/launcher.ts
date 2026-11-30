/** The file teachers download (docs/dev/agent_bridge.md, "Distribution and updates"): on every start it fetches the instance's signed connector, caches it and runs it, so the connector never needs a manual update. Stays tiny and dependency-free; logs go to stderr. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConfigError, cacheRoot, origin } from './config';
import { LAUNCHER_PROTOCOL, LauncherError, checkManifest, newestFirst, parseManifest, sha256Hex, type ConnectorManifest } from './launcherCore';
import { log } from './log';

const TIMEOUT_MS = 10_000;
const KEEP = 2;

export type ConnectorSource = 'downloaded' | 'cached' | 'fallback';

interface Resolved {
  file: string;
  manifest: ConnectorManifest;
  source: ConnectorSource;
  /** Why the cached fallback runs; only with source `fallback`. */
  reason?: string;
}

/** Network trouble, a missing file or a non-JSON answer: the cached copy may stand in. Signature and launcher-age failures are LauncherErrors and stop. */
class Unavailable extends Error {}

async function fetchBytes(url: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'Cache-Control': 'no-cache' } });
  } catch (err) {
    throw new Unavailable(`${url} could not be reached (${err instanceof Error ? err.message : String(err)})`);
  }
  if (!res.ok) throw new Unavailable(`${url} answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function fetchManifest(frontend: string): Promise<ConnectorManifest> {
  const bytes = await fetchBytes(`${frontend}/agent/manifest.json`);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Unavailable('the connector manifest is not JSON (is this installation built with the connector?)');
  }
  return parseManifest(raw);
}

/** Writes through a temporary file, so a killed launcher never leaves a truncated connector. */
async function writeAtomic(file: string, bytes: Uint8Array | string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, bytes);
  await fs.rename(tmp, file);
}

async function readFileOrNull(file: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await fs.readFile(file));
  } catch {
    return null;
  }
}

/** The cached connector of *m* when its bytes still match, else null. */
async function cachedFile(root: string, m: ConnectorManifest): Promise<string | null> {
  const file = path.join(root, m.version, m.file);
  const bytes = await readFileOrNull(file);
  return bytes && sha256Hex(bytes) === m.sha256 ? file : null;
}

/** The newest cached connector whose stored manifest still verifies (signature, launcher age, hash). */
async function newestVerifiedCache(root: string, keys: readonly string[]): Promise<{ file: string; manifest: ConnectorManifest } | null> {
  let names: string[];
  try {
    names = (await fs.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return null;
  }
  for (const name of newestFirst(names)) {
    try {
      const stored = await readFileOrNull(path.join(root, name, 'manifest.json'));
      if (!stored) continue;
      const manifest = parseManifest(JSON.parse(new TextDecoder().decode(stored)));
      if (manifest.version !== name) continue;
      checkManifest(manifest, keys);
      const file = await cachedFile(root, manifest);
      if (file) return { file, manifest };
    } catch {
      // A broken or foreign entry is skipped, never run.
    }
  }
  return null;
}

async function prune(root: string, keep: string): Promise<void> {
  try {
    const names = newestFirst((await fs.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name));
    const stale = names.filter((n) => n !== keep).slice(KEEP - 1);
    for (const name of stale) await fs.rm(path.join(root, name), { recursive: true, force: true }); // NOSONAR: a handful of folders, one at a time
  } catch {
    // Nothing to prune.
  }
}

/** The connector file to run: current from the instance, or the newest verified cached copy when the instance cannot deliver it. */
async function resolveConnector(frontend: string, root: string, keys: readonly string[]): Promise<Resolved> {
  let manifest: ConnectorManifest;
  try {
    manifest = await fetchManifest(frontend);
  } catch (err) {
    if (!(err instanceof Unavailable)) throw err;
    const cached = await newestVerifiedCache(root, keys);
    if (!cached) throw new LauncherError(`Cannot load the connector: ${err.message}, and there is no cached copy yet.`);
    log(`${err.message}; using the cached connector ${cached.manifest.version}.`);
    return { ...cached, source: 'fallback', reason: err.message };
  }
  checkManifest(manifest, keys);
  const cached = await cachedFile(root, manifest);
  if (cached) return { file: cached, manifest, source: 'cached' };
  try {
    const bytes = await fetchBytes(`${frontend}/agent/${manifest.file}`);
    if (sha256Hex(bytes) !== manifest.sha256) throw new Unavailable('the downloaded connector does not match its signed checksum');
    const file = path.join(root, manifest.version, manifest.file);
    await writeAtomic(file, bytes);
    await writeAtomic(path.join(root, manifest.version, 'manifest.json'), JSON.stringify(manifest));
    log(`installed connector ${manifest.version}.`);
    await prune(root, manifest.version);
    return { file, manifest, source: 'downloaded' };
  } catch (err) {
    if (!(err instanceof Unavailable)) throw err;
    const fallback = await newestVerifiedCache(root, keys);
    if (!fallback) throw new LauncherError(`Cannot load connector ${manifest.version}: ${err.message}.`);
    log(`${err.message}; using the cached connector ${fallback.manifest.version}.`);
    return { ...fallback, source: 'fallback', reason: err.message };
  }
}

try {
  const frontend = origin('EXAMANCE_URL', process.env.EXAMANCE_URL);
  const root = path.join(cacheRoot(process.env), 'connector');
  const { file, manifest, source } = await resolveConnector(frontend, root, __BRIDGE_PUBLIC_KEYS__);
  globalThis.__EXAMANCE_LAUNCHER__ = { protocol: LAUNCHER_PROTOCOL, version: manifest.version, source };
  await import(pathToFileURL(file).href);
} catch (err: unknown) {
  let message = `failed to start: ${err instanceof Error ? err.message : String(err)}`;
  if (err instanceof ConfigError || err instanceof LauncherError) message = err.message;
  log(message);
  process.exit(1);
}
