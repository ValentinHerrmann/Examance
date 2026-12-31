import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillTemplate, inlineScriptHashes, PLACEHOLDER, withNoIndex } from '../scripts/generate-csp-headers.mjs';
import { API_PLACEHOLDER, apiConnectSources, isDemoBuild, requireApiOrigin } from '../scripts/api-origins.mjs';

const headersTemplate = readFileSync(
  fileURLToPath(new URL('../static/_headers', import.meta.url)),
  'utf-8'
);

const srcDir = fileURLToPath(new URL('../src', import.meta.url));

/** Hosts the app may name in source: XML namespaces (never fetched), form placeholders and same-machine dev addresses, none contacting a third party, except `http.cat`: the one intentional third party (issue #59), allowed by img-src in static/_headers and named as a recipient in the Art. 30 record and the privacy policy. */
// valentin-herrmann.com: outbound link only (snippet demo, new tab); the app never fetches from it.
// examtimer.valentin-herrmann.com: the default address of the room timer (issue #265), opened in a new tab on the teacher's click with the data in the URL fragment; never fetched.
const ALLOWED_HOSTS = new Set(['www.w3.org', 'localhost', 'api.example.org', 'http.cat', 'valentin-herrmann.com', 'examtimer.valentin-herrmann.com']);

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.(ts|js|svelte|css)$/.test(entry.name)) found.push(full);
  }
  return found;
}

describe('CSP header generation', () => {
  it('hashes the SvelteKit inline bootstrap exactly as a browser would', () => {
    // Byte-for-byte copy of a real adapter-static index.html bootstrap.
    const html = '<div style="display: contents"><script>\n\t\t\t\tconsole.log(1);\n\t\t\t</script></div>';
    // Independently computed: sha256 of the raw text between the tags.
    expect(inlineScriptHashes(html)).toEqual([
      'sha256-cUDChe7f5Rvy/AtvgoTm8fkdjBh5+LF7/nPechWDpiE=',
    ]);
  });

  it('ignores external scripts and inert JSON payloads', () => {
    const html = [
      '<script src="/_app/immutable/entry/app.D5rWE36V.js"></script>',
      '<script type="application/json" data-sveltekit-fetched>{"a":1}</script>',
      '<script type="module">export default 1;</script>',
    ].join('');
    expect(inlineScriptHashes(html)).toHaveLength(1);
  });

  it('ends a script where a browser does, whatever the end tag spelling (issue #247)', () => {
    const sha = (body: string) => `sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}`;
    expect(inlineScriptHashes('<script>a()</script ><script>b()</SCRIPT\n>')).toEqual([sha('a()'), sha('b()')]);
    // `</scripts>` is not an end tag, so it stays part of the body.
    expect(inlineScriptHashes('<script>c("</scripts>")</script>')).toEqual([sha('c("</scripts>")')]);
  });

  it('lets the build fill in the API origins for connect-src (issue #198)', () => {
    expect(headersTemplate).toMatch(new RegExp(`connect-src 'self' blob: ${API_PLACEHOLDER};`));
    expect(apiConnectSources({ PUBLIC_API_URL: 'https://api.example.org/' }, undefined)).toBe('https://api.example.org');
    expect(
      apiConnectSources({ PUBLIC_API_URL: 'https://api.examance.de', PUBLIC_DOMAIN_MOVE_FROM: 'old.example.org', PUBLIC_DOMAIN_MOVE_FROM_API_URL: 'https://api.old.example.org', PUBLIC_DOMAIN_MOVE_TO: 'https://examance.de' }, undefined),
    ).toBe('https://api.examance.de https://api.old.example.org');
  });

  it('names no API at all in the demo, whatever the environment says (issue #608)', () => {
    const env = { PUBLIC_DEMO: '1', PUBLIC_API_URL: 'https://api.examance.de' };
    expect(isDemoBuild(env)).toBe(true);
    expect(isDemoBuild({ PUBLIC_API_URL: 'https://api.examance.de' })).toBe(false);
    expect(apiConnectSources(env, 'release')).toBe('');
    const headers = withNoIndex(fillTemplate(headersTemplate, ['sha256-x'], ''));
    expect(headers).toContain("connect-src 'self' blob:;");
    expect(headers).toMatch(/\/\*\n {2}X-Robots-Tag: noindex, nofollow\n$/);
  });

  it('stops a build without a usable API address and says what to set', () => {
    for (const env of [{}, { PUBLIC_API_URL: ' ' }]) expect(() => apiConnectSources(env, 'release')).toThrow(/PUBLIC_API_URL is not set[\s\S]*PUBLIC_API_URL=https:/);
    for (const value of ['api.example.org', 'localhost:8000', 'ftp://api.example.org']) expect(() => requireApiOrigin({ PUBLIC_API_URL: value })).toThrow(/not an http\(s\) address/);
    expect(requireApiOrigin({ PUBLIC_API_URL: 'http://localhost:8000' })).toBe('http://localhost:8000');
  });

  it('keeps the placeholder in static/_headers so the build can fill it in', () => {
    // A hard-coded sha256- literal here means someone pinned a hash by hand again; it will go stale on the next Cloudflare Pages build.
    expect(headersTemplate).toContain(PLACEHOLDER);
    expect(headersTemplate).not.toMatch(/'sha256-[^']+'/);
  });
});

describe('src/app.html', () => {
  it('has exactly two inline scripts: the theme bootstrap and the chunk reload guard', () => {
    const html = readFileSync(fileURLToPath(new URL('../src/app.html', import.meta.url)), 'utf-8');
    const hashes = inlineScriptHashes(html);
    expect(hashes).toHaveLength(2);
    expect(html).toContain('bg_theme');
    expect(html).toContain('bg_chunk_reload');
  });
});

describe('the deployed origin is self-contained', () => {
  // The CSP is `default-src 'self'` and docs promise no external host is contacted. Two regressions got past review (pdf.js worker from cdnjs, HttpCatModal fetching http.cat), each leaking IP and User-Agent; http.cat is now deliberate (issue #59) and allowlisted above.
  it('names no off-origin host in src/', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(srcDir)) {
      const contents = readFileSync(file, 'utf-8');
      for (const [, host] of contents.matchAll(/https?:\/\/([a-zA-Z0-9._-]+)/g)) {
        if (!ALLOWED_HOSTS.has(host)) {
          offenders.push(`${file.slice(srcDir.length + 1)} → ${host}`);
        }
      }
    }
    // Bundle the asset and serve it from our own origin instead. If a new host genuinely belongs here, it needs a connect-src/img-src entry in static/_headers and a recipients entry in the Art. 30 record first.
    expect(offenders).toEqual([]);
  });
});
