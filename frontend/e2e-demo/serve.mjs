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
/** URL path to file: a request only picks from this list, it never becomes a path itself. */
const files = new Map(/** @type {string[]} */ (fs.readdirSync(root, { recursive: true })).map((file) => [`/${file}`, path.join(root, file)]));

for (const [url, file] of files) if (!fs.statSync(file).isFile()) files.delete(url);
const app = path.join(root, 'index.html');

http.createServer((req, res) => {
  const asked = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  const file = files.get(asked) ?? app;
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`[demo] http://localhost:${port}`));
