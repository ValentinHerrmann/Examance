/** Build-time constants substituted by Vite's `define` (see vite.config.ts): inlined string literals, not runtime globals, so CSP hashing in scripts/generate-csp-headers.mjs is unaffected. */
declare const __APP_VERSION__: string;
/** True for Cloudflare Pages preview builds (branch other than `release`); drives the corner banner. */
declare const __IS_PREVIEW__: boolean;
declare const __APP_COMMIT_SHA__: string;
/** GitHub Release body of this build's version (markdown), '' if none. */
declare const __RELEASE_NOTES__: string;
declare const __REPO_URL__: string;
declare const __DOCS_URL__: string;
/** Old address this build retires, or null (scripts/domain-move.mjs, issue #198). */
declare const __DOMAIN_MOVE__: { from: string; fromApiUrl: string; to: string; redirectDate: string } | null;
/** PUBLIC_API_URL as an origin, '' for the default `api.<frontend host>` (lib/api/origin.ts). */
declare const __API_URL__: string;
/** True only for `npm run build:demo` (issue #608, docs/dev/demo.md): no backend, everything in this tab's memory. */
declare const __IS_DEMO__: boolean;
/** PUBLIC_DEMO_URL, the demo's address the app links to, or ''. */
declare const __DEMO_URL__: string;
/** In a demo build PUBLIC_APP_URL, the real app the demo links to, or ''. */
declare const __APP_URL__: string;

/** Operator details for the legal pages, inlined from the build environment the same way (docs/hosting.md section 5.1); never committed. */
interface ImportMetaEnv {
  readonly VITE_LEGAL_NAME?: string;
  readonly VITE_LEGAL_STREET?: string;
  readonly VITE_LEGAL_POSTCODE_CITY?: string;
  readonly VITE_LEGAL_EMAIL?: string;
  readonly VITE_LEGAL_PHONE?: string;
}
