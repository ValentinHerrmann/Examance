// The API origins the page may connect to (issue #198), for the CSP's connect-src: PUBLIC_API_URL, plus the old API of a domain move. `npm run build` runs this file first, so a missing address stops it before anything is built.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { computeDomainMove } from './domain-move.mjs';

export const API_PLACEHOLDER = '__API_ORIGINS__';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The build's `PUBLIC_*` variables: frontend/.env, overridden by the environment.
 * @returns {Record<string, string | undefined>}
 */
export function buildEnv() {
  return { ...loadEnv('production', root, 'PUBLIC_'), ...process.env };
}

/**
 * True for `npm run build:demo` (issue #608): a build without any API.
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function isDemoBuild(env) {
  return env.PUBLIC_DEMO === '1';
}

/**
 * The origin in PUBLIC_API_URL; throws a message that says what to set.
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function requireApiOrigin(env) {
  const configured = env.PUBLIC_API_URL?.trim() ?? '';
  const url = URL.canParse(configured) ? new URL(configured) : null;
  if (url?.protocol === 'https:' || url?.protocol === 'http:') return url.origin;
  throw new Error(
    [
      configured ? `PUBLIC_API_URL is not an http(s) address: "${configured}".` : 'PUBLIC_API_URL is not set.',
      'Set it to the address of the API this build talks to, in frontend/.env or in the build environment (Cloudflare Pages: Settings -> Variables and Secrets, for production and preview):',
      '  PUBLIC_API_URL=https://api.examance.example.org',
      'For a build you only try out on this computer: PUBLIC_API_URL=http://localhost:8000',
      'See docs/hosting.md, section 5.1.',
    ].join('\n')
  );
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {string | undefined} branch Cloudflare Pages branch (`CF_PAGES_BRANCH`).
 * @returns {string} Space-separated CSP source list; empty in a demo build, so the browser itself blocks any backend.
 */
export function apiConnectSources(env, branch) {
  if (isDemoBuild(env)) return '';
  const origins = new Set([requireApiOrigin(env)]);
  const move = computeDomainMove(env, branch);
  if (move?.fromApiUrl) origins.add(move.fromApiUrl);
  return [...origins].join(' ');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(`[build] API: ${requireApiOrigin(buildEnv())}`);
  } catch (err) {
    console.error(`[build] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
}
