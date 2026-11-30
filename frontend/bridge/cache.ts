/** The bridge's disk cache: engine files, TeX Live files and formats per version under `<cacheDir>`; holds template and TeX Live code only, never account data. */
import fs from 'node:fs/promises';
import path from 'node:path';

/** A path inside *root* for the relative *rel*, or null when it would escape (a hostile manifest). */
export function within(root: string, rel: string): string | null {
  const full = path.resolve(root, rel);
  return full.startsWith(path.resolve(root) + path.sep) ? full : null;
}

export async function readCached(file: string | null): Promise<Uint8Array | null> {
  if (!file) return null;
  try {
    return new Uint8Array(await fs.readFile(file));
  } catch {
    return null;
  }
}

/** Writes through a temporary file, so a killed bridge never leaves a truncated entry. */
export async function writeCached(file: string | null, bytes: Uint8Array): Promise<void> {
  if (!file) return;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, file);
  } catch {
    // A cache that cannot be written only costs a download next time.
  }
}

/** Removes the cache folders of other bridge versions next to *cacheDir*. */
export async function pruneOtherVersions(cacheDir: string): Promise<void> {
  const parent = path.dirname(cacheDir);
  const own = path.basename(cacheDir);
  try {
    for (const entry of await fs.readdir(parent, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== own && /^\d+\.\d+\.\d+/.test(entry.name)) {
        await fs.rm(path.join(parent, entry.name), { recursive: true, force: true }); // NOSONAR: a handful of folders, one at a time
      }
    }
  } catch {
    // Nothing to prune yet.
  }
}
