// `npm run bridge:build`: bundles the agent bridge (frontend/bridge/, issue #361, docs/dev/agent_bridge.md) into one Node ESM file the instance serves for download; `npm run build` runs it first, the output is generated and never committed.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'static', 'agent');
const outFile = 'examance-mcp.mjs';

/** Root VERSION (the release number); 0.0.0 for a development checkout, which the server does not check. */
function version() {
  try {
    return fs.readFileSync(path.join(root, '..', 'VERSION'), 'utf8').trim() || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const engineSums = fs.readFileSync(path.join(root, 'static', 'core', 'latex-engine', 'SHA256SUMS'), 'utf8');

fs.rmSync(outDir, { recursive: true, force: true });
await build({
  input: path.join(root, 'bridge', 'index.ts'),
  platform: 'node',
  // The app's tsconfig extends the one `svelte-kit sync` generates, which a clean CI checkout lacks; the alias below is all the bridge needs.
  tsconfig: false,
  resolve: { alias: { '#lib': path.join(root, 'src', 'lib') } },
  transform: {
    define: {
      __BRIDGE_VERSION__: JSON.stringify(version()),
      __ENGINE_SUMS__: JSON.stringify(engineSums),
    },
  },
  // Loaded lazily by keyDerivation.ts for password KEKs only; the bridge never derives one.
  external: ['argon2-browser'],
  output: {
    dir: outDir,
    entryFileNames: outFile,
    format: 'esm',
    codeSplitting: false,
    banner: '#!/usr/bin/env node',
    minify: false,
  },
  logLevel: 'warn',
});

const bytes = fs.readFileSync(path.join(outDir, outFile));
fs.writeFileSync(path.join(outDir, 'SHA256SUMS'), `${createHash('sha256').update(bytes).digest('hex')}  ${outFile}\n`);
console.log(`bridge: ${path.relative(root, path.join(outDir, outFile))} (${(bytes.length / 1024).toFixed(0)} KiB, version ${version()})`);
