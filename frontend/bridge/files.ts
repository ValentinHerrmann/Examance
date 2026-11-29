/** Local files a tool reads or writes on the agent's behalf, kept under the working directory or the cache, so a misled agent cannot touch other files. */
import path from 'node:path';
import { within } from './cache';
import type { BridgeConfig } from './config';

/** The absolute path of *target* when it lies under the working directory or the cache and has one of *exts*; throws otherwise. */
export function localFile(config: BridgeConfig, target: string, exts: readonly string[], label: string): string {
  const full = path.resolve(target);
  const inside = [process.cwd(), config.cacheDir].some((root) => within(root, full) === full);
  if (!inside || !exts.includes(path.extname(full).toLowerCase())) {
    throw new Error(`${label} must be a ${exts.join('/')} file under ${process.cwd()} or ${config.cacheDir}.`);
  }
  return full;
}
