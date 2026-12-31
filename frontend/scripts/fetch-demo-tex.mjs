// First step of `npm run build:demo` (issue #608, docs/dev/demo.md): the TeX files named in demo-tex.lock.json into static/demo-tex/, or a local pack named by DEMO_TEX_PACK.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';

const TARGET = path.resolve('static/demo-tex');
const STAMP = path.join(TARGET, '.sha256');
const sha256 = (/** @type {Uint8Array} */ bytes) => createHash('sha256').update(bytes).digest('hex');

/** @returns {Promise<Uint8Array>} */
async function download(/** @type {string} */ url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      if (attempt === 4) throw new Error(`${url}: ${err instanceof Error ? err.message : err}`, { cause: err });
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

const lock = JSON.parse(fs.readFileSync(path.resolve('scripts/demo-tex.lock.json'), 'utf8'));
const local = process.env.DEMO_TEX_PACK;
if (!local && fs.existsSync(STAMP) && fs.readFileSync(STAMP, 'utf8') === lock.sha256) {
  console.log(`[demo-tex] ${lock.tag} is in place.`);
} else {
  const bytes = local ? new Uint8Array(fs.readFileSync(local)) : await download(lock.url);
  const hash = sha256(bytes);
  if (!local && hash !== lock.sha256) throw new Error(`[demo-tex] ${lock.url} has SHA-256 ${hash}, demo-tex.lock.json says ${lock.sha256}.`);
  fs.rmSync(TARGET, { recursive: true, force: true });
  const files = Object.entries(unzipSync(bytes)).filter(([name]) => !name.endsWith('/'));
  for (const [name, content] of files) {
    const file = path.resolve(TARGET, name);
    if (!file.startsWith(TARGET + path.sep)) throw new Error(`[demo-tex] ${name} leaves the target folder.`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  fs.writeFileSync(STAMP, hash);
  console.log(`[demo-tex] ${files.length} files from ${local ?? lock.tag}.`);
}
