// `npm run bridge:build`: bundles the agent connector (frontend/bridge/, issue #361, docs/dev/agent_bridge.md) and its launcher into static/agent/, with a manifest signed by the instance's Ed25519 key; `npm run build` runs it first, the output is generated and never committed.
// `npm run bridge:keygen` (`--keygen`) writes a new signing key to .bridge-signing-key and prints its public key.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'static', 'agent');
const launcherFile = 'examance-mcp.mjs';
const connectorFile = 'connector.mjs';
/** Must equal LAUNCHER_PROTOCOL in bridge/launcherCore.ts when the connector needs a newer launcher; 1 accepts every launcher. */
const MIN_LAUNCHER = 1;
const keyFile = path.resolve(root, process.env.BRIDGE_SIGNING_KEY_FILE || '.bridge-signing-key');

/** The raw public key (base64url) of a key object. */
const publicX = (key) => createPublicKey(key).export({ format: 'jwk' }).x;

if (process.argv.includes('--keygen')) {
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  try {
    fs.writeFileSync(keyFile, pem, { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    console.error(`bridge: ${keyFile} exists already; delete it first to replace the key (teachers then download the connector again).`);
    process.exit(1);
  }
  const der = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
  console.log(`bridge: signing key written to ${keyFile} (keep it and back it up).`);
  console.log(`  public key: ${publicX(privateKey)}`);
  console.log(`  for a build environment variable: BRIDGE_SIGNING_KEY=${der}`);
  process.exit(0);
}

/** The signing key from BRIDGE_SIGNING_KEY (PEM or base64 PKCS#8 DER) or the key file; a build without one fails. */
function signingKey() {
  const raw = process.env.BRIDGE_SIGNING_KEY?.trim() || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8') : '');
  if (!raw) {
    console.error('bridge: no signing key. Set BRIDGE_SIGNING_KEY or run `npm run bridge:keygen` once (docs/hosting.md, "Connector signing key").');
    process.exit(1);
  }
  const key = raw.includes('-----BEGIN') ? createPrivateKey(raw) : createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ed25519') {
    console.error('bridge: the signing key must be an Ed25519 key.');
    process.exit(1);
  }
  return key;
}

/** Root VERSION (the release number); 0.0.0 for a development checkout, which the server does not check. */
function version() {
  try {
    return fs.readFileSync(path.join(root, '..', 'VERSION'), 'utf8').trim() || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const key = signingKey();
const publicKeys = [publicX(key), ...(process.env.BRIDGE_SIGNING_PREVIOUS_PUBLIC_KEYS ?? '').split(/[\s,]+/).filter(Boolean)];
const engineSums = fs.readFileSync(path.join(root, 'static', 'core', 'latex-engine', 'SHA256SUMS'), 'utf8');
// PDFium renders scans for the connector's ink check; served gzipped beside the connector and pinned by its checksum in the bundle.
const pdfium = fs.readFileSync(path.join(root, 'node_modules', '@embedpdf', 'pdfium', 'dist', 'pdfium.wasm'));

async function bundle(input, file, external) {
  const { build } = await import('rolldown');
  await build({
    input: path.join(root, 'bridge', input),
    platform: 'node',
    // The app's tsconfig extends the one `svelte-kit sync` generates, which a clean CI checkout lacks; the alias below is all the bridge needs.
    tsconfig: false,
    resolve: { alias: { '#lib': path.join(root, 'src', 'lib') } },
    transform: {
      define: {
        __BRIDGE_VERSION__: JSON.stringify(version()),
        __ENGINE_SUMS__: JSON.stringify(engineSums),
        __PDFIUM_SHA256__: JSON.stringify(createHash('sha256').update(pdfium).digest('hex')),
        __BRIDGE_PUBLIC_KEYS__: JSON.stringify(publicKeys),
      },
    },
    external,
    output: { dir: outDir, entryFileNames: file, format: 'esm', codeSplitting: false, banner: '#!/usr/bin/env node', minify: false },
    logLevel: 'warn',
  });
  return fs.readFileSync(path.join(outDir, file));
}

fs.rmSync(outDir, { recursive: true, force: true });
// argon2-browser is loaded lazily by keyDerivation.ts for password KEKs only; the bridge never derives one.
const connector = await bundle('index.ts', connectorFile, ['argon2-browser']);
const launcher = await bundle('launcher.ts', launcherFile, []);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifest = { version: version(), file: connectorFile, sha256: sha256(connector), min_launcher: MIN_LAUNCHER };
// Must match signedBytes() in bridge/launcherCore.ts.
const signed = Buffer.from(`examance-connector\n${manifest.version}\n${manifest.file}\n${manifest.sha256}\n${manifest.min_launcher}`, 'utf8');
const full = { ...manifest, key: publicKeys[0], signature: sign(null, signed, key).toString('base64url') };
fs.writeFileSync(path.join(outDir, 'pdfium.wasm.gz'), gzipSync(pdfium, { level: 9 }));
fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(full, null, 2)}\n`);
fs.writeFileSync(path.join(outDir, 'SHA256SUMS'), `${sha256(launcher)}  ${launcherFile}\n${manifest.sha256}  ${connectorFile}\n`);
console.log(`bridge: launcher ${(launcher.length / 1024).toFixed(0)} KiB, connector ${(connector.length / 1024).toFixed(0)} KiB, version ${manifest.version}, key ${publicKeys[0]}`);
