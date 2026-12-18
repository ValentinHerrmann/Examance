/** Local files a tool reads or writes on the agent's behalf, kept under the working directory or the cache, so a misled agent cannot touch other files. Each function checks the path itself, right before the file system call. */
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BridgeConfig } from './config';

function refused(config: BridgeConfig, exts: readonly string[], label: string): Error {
  return new Error(`${label} must be a ${exts.join('/')} file under ${process.cwd()} or ${config.cacheDir}.`);
}

export interface WriteOptions {
  /** A further folder the file may go to (the private temporary folder of `privateTempDir`). */
  extraRoot?: string;
  /** False refuses an existing file instead of replacing it. */
  overwrite?: boolean;
  /** False keeps the file out of the persistent cache (decrypted student data). */
  cache?: boolean;
}

async function writeOwnerOnly(full: string, bytes: Uint8Array, overwrite: boolean, label: string): Promise<void> {
  await fs.mkdir(path.dirname(full), { recursive: true });
  try {
    await fs.writeFile(full, bytes, { flag: overwrite ? 'w' : 'wx', mode: 0o600 });
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${full} exists already; choose another ${label}.`);
    throw err;
  }
}

/** Whether *full* (absolute) lies inside *root*; the root itself does not count. */
function within(full: string, root: string): boolean {
  return full.startsWith(path.resolve(root) + path.sep);
}

/** Writes *bytes* to *target* (creating its folder, owner-only permissions) and returns the absolute path. */
export async function writeLocalFile(config: BridgeConfig, target: string, exts: readonly string[], label: string, bytes: Uint8Array, opts: WriteOptions = {}): Promise<string> {
  const full = path.resolve(target);
  if (!exts.includes(path.extname(full).toLowerCase())) throw refused(config, exts, label);
  const roots = [process.cwd(), ...(opts.cache === false ? [] : [config.cacheDir]), ...(opts.extraRoot ? [opts.extraRoot] : [])];
  for (const root of roots) {
    if (within(full, root)) {
      await writeOwnerOnly(full, bytes, opts.overwrite !== false, label);
      return full;
    }
  }
  throw refused(config, exts, label);
}

const TEMP_PREFIX = 'examance-scans-';
const STALE_MS = 12 * 3600_000;
let tempDir: string | null = null;

/** Removes temporary folders that a killed connector left behind. */
async function sweepStaleTempDirs(): Promise<void> {
  try {
    for (const entry of await fs.readdir(os.tmpdir(), { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(TEMP_PREFIX)) continue;
      const dir = path.join(os.tmpdir(), entry.name);
      if (Date.now() - (await fs.stat(dir)).mtimeMs > STALE_MS) await fs.rm(dir, { recursive: true, force: true }); // NOSONAR: a few folders, one at a time
    }
  } catch {
    // Nothing to sweep.
  }
}

/** An owner-only temporary folder for decrypted student files, deleted when the connector exits (also on SIGINT/SIGTERM/SIGHUP); leftovers of a killed run go after 12 h. */
export async function privateTempDir(): Promise<string> {
  if (tempDir) return tempDir;
  await sweepStaleTempDirs();
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
  const dir = tempDir;
  process.on('exit', () => fsSync.rmSync(dir, { recursive: true, force: true }));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(0));
  return dir;
}

/** Reads *target* (at most *maxBytes*) and returns its absolute path and content. */
export async function readLocalFile(config: BridgeConfig, target: string, exts: readonly string[], label: string, maxBytes: number): Promise<{ path: string; content: Buffer }> {
  const full = path.resolve(target);
  if (!exts.includes(path.extname(full).toLowerCase())) throw refused(config, exts, label);
  for (const root of [process.cwd(), config.cacheDir]) {
    if (within(full, root)) {
      if ((await fs.stat(full)).size > maxBytes) throw new Error(`${label} is larger than ${Math.round(maxBytes / 1048576)} MB.`);
      return { path: full, content: await fs.readFile(full) };
    }
  }
  throw refused(config, exts, label);
}
