// The committed browser engine (static/core/latex-engine/*.gz) unpacked into a directory, as node-run.mts and worker-run.mts read it, and those scripts run from others.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Writes xetex.wasm, xdvipdfmx.wasm and icudt78l.dat into `dir` and returns it. */
export function unpackEngine(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['xetex.wasm', 'xdvipdfmx.wasm', 'icudt78l.dat']) {
    fs.writeFileSync(path.join(dir, name), zlib.gunzipSync(fs.readFileSync(path.resolve('static/core/latex-engine', `${name}.gz`))));
  }
  return dir;
}

/** Runs another engine script with the locked vite-node (by its path, never a PATH lookup), from the frontend directory. */
export function viteNode(script: string, args: string[], env: NodeJS.ProcessEnv = {}): SpawnSyncReturns<string> {
  const cli = path.resolve('node_modules/vite-node/dist/cli.mjs');
  return spawnSync(process.execPath, [cli, path.join('scripts/latex-engine', script), ...args], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 2 ** 20 });
}
