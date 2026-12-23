# Frontend build and CSP headers

Deployment topology is in `docs/deployment.md`. This file covers what bites during the build.

## Build

`npm run build` first checks `PUBLIC_API_URL` (`scripts/api-origins.mjs`; dev, tests and `svelte-kit sync` do not need it), then goes through `frontend/scripts/build.mjs`: the Vite build, then a check that no file exceeds Cloudflare Pages' 25 MiB per-file limit (the build fails instead of the upload). Nothing is downloaded during a build: the LaTeX engine is committed gzipped in `static/core/latex-engine/` (issue #346; rebuilt and checked by `.github/workflows/latex-engine.yml`), and its TeX Live tree comes from the API at runtime.

## Response headers / CSP

Response headers come from `frontend/static/_headers`, which is a **template**. `npm run build` runs `scripts/generate-csp-headers.mjs`, which replaces the `__INLINE_SCRIPT_HASHES__` token in `script-src` with the SHA-256 of every inline script in `build/**/*.html`.

- **Never hard-code a `sha256-` literal there.** SvelteKit's inline bootstrap embeds the content-hashed entry chunk filenames, so its hash changes with any bundle change (including a dependency or Node version difference between your machine and the Pages build image). A pinned hash takes the deployed app down with "Executing inline script violates the following Content Security Policy directive". `tests/cspHeaders.test.ts` guards this.
- The no-flash theme script in `app.html` is hashed like any other inline script.
- The policy is `script-src 'self'` with no CDN allowances. Third-party assets (e.g. the pdf.js worker, see `src/lib/pdf/pdfjs.ts`) must be bundled and served from our own origin: required by the CSP and by the "no third-party transfer" claims in `docs/`.
- **Library WASM files** (PDFium in `lib/pdf/embedpdf.ts`, ZXing in `lib/workers/qrWorker.ts`) are bundled through Vite's `?url` and handed to the library; never leave one at its default, which fetches from jsDelivr. A console CSP block on `fastly.jsdelivr.net` means a library was left at its default: ZXing was, and the scanner read no QR code in browsers without `BarcodeDetector` (Chrome on Windows/Linux, Firefox).
- **pdf.js decoders** (`jbig2`, `openjpeg`, `qcms` from `pdfjs-dist/wasm/`) are copied by `pdfjsWasmPlugin` (`vite.config.ts`) to the fixed, unhashed path `/pdfjs/wasm/`, which `loadPdfjs()` passes as `wasmUrl`: pdf.js fetches them by file name. Without them pdf.js 6 silently skips JBIG2 and JPX images, so scanner PDFs with a compressed ink layer render nearly blank and their QR codes are never read. `quickjs-eval` (PDF JavaScript) is deliberately not shipped.

## Diagnosing a CSP console error on a deployed stack

A console error reading `Executing inline script violates the following Content Security Policy directive 'script-src 'self' …'` on a deployed stack is **not** a CORS error and **not** a build failure. It means a Cloudflare dashboard feature (Web Analytics above all, also Rocket Loader, Email Obfuscation and Bot Fight Mode / JavaScript Detections, which injects a `/cdn-cgi/challenge-platform/` loader whose hash changes per request) is rewriting the HTML after the build hashed it. Turn the feature off; never widen `script-src`. With the bot detection blocked, Cloudflare can then score the browser as a bot and answer its script requests with a challenge page: `Failed to load module script … MIME type of "text/html"` in one browser while another works. Turn bot detection off for the frontend host (Security → Bots), or skip it for `/_app/*`.

A tab opened before an update asks for script files the new deployment no longer has. Pages used to answer such a request with `index.html` under the one-year `/_app/immutable/*` cache, so browsers and Cloudflare's edge kept the HTML for that name, and because Vite names files by content, a later build that brought the same file back still got the cached HTML (one browser or one location broken, others fine). The Pages Function `frontend/functions/_app/immutable/[[path]].js` (only route of the project) now answers a missing file with 404 `no-store` and sets the long cache and the `.mjs`/`.wasm` content types itself, because Pages does not apply `_headers` to Function responses: keep it in step with `static/_headers`. After a poisoned entry existed, purge the Cloudflare cache once. The inline guard in `src/app.html` reloads once (at most every 5 minutes, `sessionStorage` key `bg_chunk_reload`) on `vite:preloadError` or a failed dynamic import.

`lib/utils/cspDiagnostics.ts` says so at runtime, `npm run csp:verify` guards the build side, and `docs/hosting.md` §5.3 has the full checklist.

## Local LaTeX preload

The root layout boots the local engine ahead of the first compile (`lib/latex/preload.ts`, issue #51). The worker fetches the engine from our own origin (`/core/latex-engine/`) and the TeX Live files through the main thread from the API (`/api/v1/texlive/*`, an origin `connect-src` already allows). It needs no extra CSP source beyond `'wasm-unsafe-eval'` and no COEP header: the engine uses Asyncify, not JSPI or shared memory, so the page need not be cross-origin isolated (only `Cross-Origin-Opener-Policy` is set). The compiler is imported lazily so the worker asset stays out of the root-layout chunk.

## Keep heavy libraries out of the eager graph

The root layout and list routes (`/exams`, ...) must not statically reach CodeMirror, EmbedPDF, fflate/unpacker or the LaTeX compiler. Rules: `import type` for anything from `@embedpdf/snippet` (a value import defeats `import("#lib/pdf/embedpdf")`); open the exercise editor through `exercises/LazyExerciseEditorModal.svelte` and other dialogs that need CodeMirror (`AiPromptDialog`) through `{#await import(...) then { default: X }}`; shared stores and constants that eager UI needs live in tiny modules (`latex/downloadProgress.ts` holds `latexDownloadProgress` and `engineFallbackStore`, `export/reviewPrintDefaults.ts`), never in the heavy module. Check after a change: build with `npx vite build` and follow the static `import` statements from `build/_app/immutable/nodes/0.*.js` and the route's node. The logo and icons in `static/` are small downscaled PNGs (`logo-64`, `logo-128`, `favicon-32`, `apple-touch-icon`, `icon-192`, `icon-512`); never point an `<img>` at a large source image.

## Preview app name

`frontend/scripts/preview-branding.mjs` runs after `vite build` on every non-`release` Cloudflare Pages branch and renames the installed app to "Examance Preview" (`build/manifest.json`, page title, iOS app title), so the preview and production PWAs can be installed side by side. It edits `build/` only.
