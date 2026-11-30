/** Local files a tool reads or writes on the agent's behalf, kept under the working directory or the cache, so a misled agent cannot touch other files. Each function checks the path itself, right before the file system call. */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BridgeConfig } from './config';

function refused(config: BridgeConfig, exts: readonly string[], label: string): Error {
  return new Error(`${label} must be a ${exts.join('/')} file under ${process.cwd()} or ${config.cacheDir}.`);
}

/** Writes *bytes* to *target* (creating its folder) and returns the absolute path. */
export async function writeLocalFile(config: BridgeConfig, target: string, exts: readonly string[], label: string, bytes: Uint8Array): Promise<string> {
  const full = path.resolve(target);
  if (!exts.includes(path.extname(full).toLowerCase())) throw refused(config, exts, label);
  for (const root of [process.cwd(), config.cacheDir]) {
    if (full.startsWith(path.resolve(root) + path.sep)) {
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, bytes);
      return full;
    }
  }
  throw refused(config, exts, label);
}

/** Reads *target* (at most *maxBytes*) and returns its absolute path and content. */
export async function readLocalFile(config: BridgeConfig, target: string, exts: readonly string[], label: string, maxBytes: number): Promise<{ path: string; content: Buffer }> {
  const full = path.resolve(target);
  if (!exts.includes(path.extname(full).toLowerCase())) throw refused(config, exts, label);
  for (const root of [process.cwd(), config.cacheDir]) {
    if (full.startsWith(path.resolve(root) + path.sep)) {
      if ((await fs.stat(full)).size > maxBytes) throw new Error(`${label} is larger than ${Math.round(maxBytes / 1048576)} MB.`);
      return { path: full, content: await fs.readFile(full) };
    }
  }
  throw refused(config, exts, label);
}
