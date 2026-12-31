import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
// vitest/config's defineConfig knows about the `test` block below.
import { defineConfig, type Plugin } from 'vitest/config';
import { loadEnv } from 'vite';
import wasm from 'vite-plugin-wasm';
import tailwindcss from '@tailwindcss/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import { isDemoBuild } from './scripts/api-origins.mjs';
import { computeDomainMove } from './scripts/domain-move.mjs';

/** Serves `pdfjs-dist/wasm/` (JBIG2, OpenJPEG and ICC decoders plus their JS fallbacks) at the fixed, unhashed, same-origin path `/pdfjs/wasm/` that `lib/pdf/pdfjs.ts` passes to pdf.js as `wasmUrl`: pdf.js fetches them by file name, so `?url` imports (hashed) cannot work. */
function pdfjsWasmPlugin(): Plugin {
  const dir = fileURLToPath(new URL('./node_modules/pdfjs-dist/wasm/', import.meta.url));
  const prefix = '/pdfjs/wasm/';
  // quickjs-eval runs JavaScript embedded in PDFs (scripting, off in the app): never shipped.
  const files = () => readdirSync(dir).filter((f) => /^(jbig2|openjpeg|qcms)[\w.-]*\.(wasm|js)$/.test(f));
  return {
    name: 'pdfjs-wasm-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.startsWith(prefix) ? decodeURIComponent(req.url.slice(prefix.length).split('?')[0]) : '';
        if (!name || !files().includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(dir + name));
      });
    },
    generateBundle() {
      // Client build only: the SSR build output is never served.
      if (this.environment?.name !== 'client') return;
      for (const name of files()) {
        this.emitFile({ type: 'asset', fileName: `pdfjs/wasm/${name}`, source: readFileSync(dir + name) });
      }
    },
  };
}

/** Root VERSION file (release number, written by deploy-release.yml); falls back for older checkouts. */
function readVersionFile(): string {
  try {
    return readFileSync(fileURLToPath(new URL('../VERSION', import.meta.url)), 'utf-8').trim();
  } catch {
    return '0.0.0';
  }
}

/** Root RELEASE_NOTES.md (the GitHub Release body, written by deploy-release.yml); empty when absent. */
function readReleaseNotes(): string {
  try {
    return readFileSync(fileURLToPath(new URL('../RELEASE_NOTES.md', import.meta.url)), 'utf-8').trim();
  } catch {
    return '';
  }
}

/** PREVIEW_VERSION (`<release>-PR#<n> [<built-at>]`) is committed by deploy-preview.yml; Pages knows no PR numbers. */
function readPreviewVersionFile(): string {
  try {
    return readFileSync(fileURLToPath(new URL('../PREVIEW_VERSION', import.meta.url)), 'utf-8').trim();
  } catch {
    return '';
  }
}

/** Pages sets CF_PAGES_BRANCH: `release` is production, anything else a preview, never mistaken for its release. */
function computeAppVersion(): string {
  const branch = process.env.CF_PAGES_BRANCH;
  if (!branch) return '0.0.0-dev'; // local dev, vitest, ad-hoc builds
  if (branch === 'release') return readVersionFile();
  const preview = readPreviewVersionFile();
  if (preview) return preview;
  // Fallback for a preview build that never went through deploy-preview.yml (e.g. a manual branch push straight to `preview`): short commit SHA.
  const sha = (process.env.CF_PAGES_COMMIT_SHA ?? '').slice(0, 7);
  return sha ? `${readVersionFile()}-${sha}` : readVersionFile();
}

/** Any Pages branch other than `release` is a preview; local dev and vitest are not (no banner). */
function computeIsPreview(): boolean {
  const branch = process.env.CF_PAGES_BRANCH;
  return !!branch && branch !== 'release';
}

/** Linked next to the version tag: release builds link their GitHub Release, others their commit. */
const REPO_URL = 'https://github.com/ValentinHerrmann/Examance';

/** Build variables from frontend/.env (template: .env.example) and the environment; the environment wins, so hosting settings override the file. */
type BuildEnv = Record<string, string | undefined>;

/** Documentation site (VitePress, docs/); linked in the footer and, per section, from the in-app help (lib/help/docsLink.ts). */
function computeDocsUrl(env: BuildEnv): string {
  const url = env.PUBLIC_DOCS_URL || 'https://docs.examance.de/';
  // docsHref resolves "user/…" against it, which would drop a last path segment without the slash.
  return url.endsWith('/') ? url : `${url}/`;
}

/** Full commit SHA of this build, when Cloudflare Pages provides one. */
function computeCommitSha(): string {
  return process.env.CF_PAGES_COMMIT_SHA ?? '';
}

// On loopback the app calls its own /api (lib/api/origin.ts), which dev and `vite preview` proxy to the local backend.
const API_PROXY = { '/api': { target: 'http://localhost:8000', changeOrigin: true } };

/** PUBLIC_API_URL as an origin; '' means the default `api.<frontend host>`, decided in the browser. */
function computeApiUrl(env: BuildEnv): string {
  const raw = env.PUBLIC_API_URL?.trim();
  return raw ? new URL(raw).origin : '';
}

/** A configured page address, or '' (which hides the links to it). */
function pageUrl(raw: string | undefined): string {
  return raw?.trim() ? new URL(raw.trim()).href : '';
}

export default defineConfig(({ mode }) => {
  const env: BuildEnv = { ...loadEnv(mode, import.meta.dirname, 'PUBLIC_'), ...process.env };
  return {
    plugins: [
      tailwindcss(),
      wasm(),
      pdfjsWasmPlugin(),
      // SvelteKit 3 reads its config here (svelte.config.js is gone). `version.name` stays at its default so "new deployment" detection works; the CSP hash comes from the build output.
      sveltekit({
        adapter: adapter({ pages: 'build', assets: 'build', fallback: 'index.html', precompress: false, strict: true }),
        preprocess: vitePreprocess(),
        // Installed (PWA) apps stay open for days: poll for new deployments so UpdateNotice can prompt a reload.
        version: { pollInterval: 5 * 60 * 1000 },
      }),
      // No-op outside Vitest; inside it, resolves Svelte's browser build for jsdom.
      svelteTesting(),
    ],
    // Dependencies the dev scanner cannot see (dnd-kit's Svelte package, worker imports): found late, they reload open pages (broke Playwright).
    optimizeDeps: { include: ['@dnd-kit/dom', '@dnd-kit/dom/sortable', '@dnd-kit/svelte > @dnd-kit/abstract', '@dnd-kit/svelte > @dnd-kit/state', 'zxing-wasm/reader'] },
    define: {
      __APP_VERSION__: JSON.stringify(computeAppVersion()),
      __IS_PREVIEW__: JSON.stringify(computeIsPreview()),
      __APP_COMMIT_SHA__: JSON.stringify(computeCommitSha()),
      __RELEASE_NOTES__: JSON.stringify(readReleaseNotes()),
      __REPO_URL__: JSON.stringify(REPO_URL),
      __DOCS_URL__: JSON.stringify(computeDocsUrl(env)),
      // A demo build (issue #608) belongs to no address move and knows no API address at all.
      __DOMAIN_MOVE__: JSON.stringify(isDemoBuild(env) ? null : computeDomainMove(env, process.env.CF_PAGES_BRANCH)),
      __API_URL__: JSON.stringify(isDemoBuild(env) ? '' : computeApiUrl(env)),
      __IS_DEMO__: JSON.stringify(isDemoBuild(env)),
      // The demo and the real app link to each other (issue #608).
      __DEMO_URL__: JSON.stringify(isDemoBuild(env) ? '' : pageUrl(env.PUBLIC_DEMO_URL)),
      __APP_URL__: JSON.stringify(isDemoBuild(env) ? pageUrl(env.PUBLIC_APP_URL) : ''),
    },
    test: {
      // Vitest must only pick up unit tests: the Playwright specs under e2e/ are named *.spec.ts, which Vitest's default include pattern also matches.
      include: ['tests/**/*.test.ts'],
      setupFiles: ['tests/setup/i18n.ts'],
      // Real Argon2id at 64 MiB per call would slow every crypto test; the known-answer test imports the real module as `hash-wasm-real`.
      alias: [
        { find: /^hash-wasm$/, replacement: fileURLToPath(new URL('./tests/mocks/argon2Mock.ts', import.meta.url)) },
        { find: /^hash-wasm-real$/, replacement: fileURLToPath(new URL('./node_modules/hash-wasm/dist/index.esm.js', import.meta.url)) },
      ],
    },
    worker: {
      format: 'es',
      rolldownOptions: { external: [/\.wasm$/] },
    },
    build: {
      // ES2022 includes native top-level await, so no TLA transform plugin is needed — vite-plugin-top-level-await re-parsed every chunk with SWC and cost ~10 s per Cloudflare Pages build.
      target: 'es2022',
      // Gzip-sizing every chunk only feeds the build log and cost ~9 s per Cloudflare Pages build.
      reportCompressedSize: false,
      rolldownOptions: {
        external: [/\.wasm$/],
        // No `output.*FileNames` overrides here — SvelteKit owns the output layout and ignores them, always emitting under `_app/immutable/`, which is what `static/_headers` targets.
      },
    },
    server: {
      port: 5173,
      // The info posters are bundled from the repo's docs (src/lib/about/posters.ts), the LaTeX package rules from the backend.
      fs: { allow: ['.', '../docs/posters', '../backend/app/services/latex_package_rules.json'] },
      proxy: API_PROXY,
    },
    preview: { proxy: API_PROXY },
  };
});
