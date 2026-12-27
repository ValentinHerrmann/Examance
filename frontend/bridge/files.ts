/** Local files a tool reads or writes on the agent's behalf, kept under the working directory or the cache, also through symbolic links, and never replaced unless the connector made them. Each function checks the path itself, right before the file system call. */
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
  /** True replaces an existing file, for files the connector names itself; otherwise an existing file is refused. */
  overwrite?: boolean;
  /** False keeps the file out of the persistent cache (decrypted student data). */
  cache?: boolean;
}

const existsAlready = (full: string, label: string): Error => new Error(`${full} exists already; choose another ${label}.`);

const { O_CREAT, O_EXCL, O_NOFOLLOW = 0, O_RDONLY, O_TRUNC, O_WRONLY } = fsSync.constants;

async function writeOwnerOnly(full: string, bytes: Uint8Array, overwrite: boolean, label: string): Promise<void> {
  await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(full, bytes, { flag: O_WRONLY | O_CREAT | O_NOFOLLOW | (overwrite ? O_TRUNC : O_EXCL), mode: 0o600 });
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw existsAlready(full, label);
    throw err;
  }
}

/** *full* with every existing folder resolved through its links; what does not exist yet is appended as given. */
async function realPath(full: string): Promise<string> {
  try {
    return await fs.realpath(full);
  } catch (err: unknown) {
    const parent = path.dirname(full);
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || parent === full) throw err;
    return path.join(await realPath(parent), path.basename(full));
  }
}

/** The file *target* names with its folder's links resolved (its own name as given, see `refuseLink`). */
async function realTarget(target: string): Promise<string> {
  const full = path.resolve(target);
  return path.join(await realPath(path.dirname(full)), path.basename(full));
}

/** Refuses a link in the file's own place; *full* is inside its folder by then. */
async function refuseLink(full: string, label: string): Promise<void> {
  const link = await fs.lstat(full).then((s) => s.isSymbolicLink(), () => false);
  if (link) throw new Error(`${label} is a symbolic link; use the file it points to, or another name.`);
}

/** Whether *full* (links resolved) lies inside *root*; the root itself does not count. */
async function within(full: string, root: string): Promise<boolean> {
  return full.startsWith((await realPath(path.resolve(root))) + path.sep);
}

/** The absolute path of *target* when it lies in one of *roots* and is no link; otherwise throws the reason. */
async function allowedPath(config: BridgeConfig, target: string, exts: readonly string[], label: string, roots: readonly string[]): Promise<string> {
  if (!exts.includes(path.extname(target).toLowerCase())) throw refused(config, exts, label);
  const full = await realTarget(target);
  for (const root of roots) {
    if (await within(full, root)) { // NOSONAR: at most three folders
      await refuseLink(full, label); // NOSONAR: at most three folders
      return full;
    }
  }
  throw refused(config, exts, label);
}

/** Refuses a target `writeLocalFile` would refuse, before the work whose result goes there; creates nothing. */
export async function checkNewFile(config: BridgeConfig, target: string, exts: readonly string[], label: string): Promise<void> {
  const full = await allowedPath(config, target, exts, label, [process.cwd(), config.cacheDir]);
  if (await fs.lstat(full).then(() => true, () => false)) throw existsAlready(full, label);
}

/** Writes *bytes* to *target* (creating its folder, owner-only permissions) and returns the absolute path. */
export async function writeLocalFile(config: BridgeConfig, target: string, exts: readonly string[], label: string, bytes: Uint8Array, opts: WriteOptions = {}): Promise<string> {
  const roots = [process.cwd(), ...(opts.cache === false ? [] : [config.cacheDir]), ...(opts.extraRoot ? [opts.extraRoot] : [])];
  const full = await allowedPath(config, target, exts, label, roots);
  await writeOwnerOnly(full, bytes, opts.overwrite === true, label);
  return full;
}

const TEMP_PREFIX = 'examance-scans-';
const STALE_MS = 12 * 3600_000;
let tempDir: string | null = null;

/** Whether the connector that made the temporary folder *name* still runs; folders without a process id (older connectors) count as running for 12 h. */
function ownerRuns(name: string, mtimeMs: number): boolean {
  const pid = Number(/^(\d+)-/.exec(name.slice(TEMP_PREFIX.length))?.[1]);
  if (!pid) return Date.now() - mtimeMs <= STALE_MS;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** Removes one temporary folder unless its connector still runs; one that cannot be read or removed stays for the next start. */
async function sweepTempDir(name: string): Promise<void> {
  const dir = path.join(os.tmpdir(), name);
  try {
    if (!ownerRuns(name, (await fs.stat(dir)).mtimeMs)) await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // The others are still swept.
  }
}

/** Removes temporary folders whose connector was killed; run at every start and before the first student file. */
export async function sweepStaleTempDirs(): Promise<void> {
  const entries = await fs.readdir(os.tmpdir(), { withFileTypes: true }).catch(() => []);
  await Promise.all(entries.filter((e) => e.isDirectory() && e.name.startsWith(TEMP_PREFIX)).map((e) => sweepTempDir(e.name)));
}

/** An owner-only temporary folder for decrypted student files, deleted when the connector exits (also on SIGINT/SIGTERM/SIGHUP); leftovers of a killed run go at the next start. */
export async function privateTempDir(): Promise<string> {
  if (tempDir) return tempDir;
  await sweepStaleTempDirs();
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), `${TEMP_PREFIX}${process.pid}-`));
  const dir = tempDir;
  process.on('exit', () => fsSync.rmSync(dir, { recursive: true, force: true }));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(0));
  return dir;
}

/** Reads *target* (at most *maxBytes*) and returns its absolute path and content. */
export async function readLocalFile(config: BridgeConfig, target: string, exts: readonly string[], label: string, maxBytes: number): Promise<{ path: string; content: Buffer }> {
  const full = await allowedPath(config, target, exts, label, [process.cwd(), config.cacheDir]);
  const stat = await fs.stat(full).catch((err: NodeJS.ErrnoException) => {
    throw err.code === 'ENOENT' ? new Error(`${target} does not exist.`) : err;
  });
  if (stat.size > maxBytes) throw new Error(`${label} is larger than ${Math.round(maxBytes / 1048576)} MB.`);
  return { path: full, content: await fs.readFile(full, { flag: O_RDONLY | O_NOFOLLOW }) };
}
