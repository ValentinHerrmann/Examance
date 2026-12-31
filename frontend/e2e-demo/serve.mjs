// Serves a finished demo build the way the static host does: unknown paths answer with the app, and the build's own CSP applies.
// Usage: node e2e-demo/serve.mjs [port]   (builds nothing; run `npm run build:demo` first)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = path.resolve('build');
const port = Number(process.argv[2] ?? 4174);
const TYPES = /** @type {Record<string, string>} */ ({
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf', '.wasm': 'application/wasm', '.woff2': 'font/woff2',
});
const csp = /Content-Security-Policy: (.*)/.exec(fs.readFileSync(path.join(root, '_headers'), 'utf8'))?.[1] ?? '';
const files = new Set(/** @type {string[]} */ (fs.readdirSync(root, { recursive: true })).filter((file) => fs.statSync(path.join(root, file)).isFile()));

http.createServer((req, res) => {
  const asked = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname).slice(1);
  const file = files.has(asked) ? asked : 'index.html';
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp });
  fs.createReadStream(path.join(root, file)).pipe(res);
}).listen(port, () => console.log(`[demo] http://localhost:${port}`));
