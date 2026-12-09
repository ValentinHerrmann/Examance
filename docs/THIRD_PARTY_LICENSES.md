# Third-Party Dependencies and Subresource Integrity (SRI) Manifest

This document details the third-party software components and licenses used in Examance, and the current state of the Subresource Integrity (SRI) control over the WASM modules among them.

Examance itself is licensed under the GNU General Public License v3.0 (`LICENSE`). The permissive (MIT) components listed below are compatible with it.

> **SRI is not currently enforced.** See §1 below and `legal_audit_dsgvo.md` §5 for the authoritative statement of what this means and why — this document does not restate the reasoning, only the fact.

---

## 1. WebAssembly (WASM) Modules & Vendored Assets

| Package | Version | License | Integrity Hash (SHA-256) |
|---|---|---|---|
| **hash-wasm** (Argon2id; WASM inlined in the JS module) | 4.13.0 | MIT | bundled as a hashed build asset |
| **zxing-wasm** | 1.2.3 | MIT | `sha256-PLACEHOLDER_FILL_AFTER_VENDORING` |
| **The browser LaTeX engine**: XeTeX and xdvipdfmx from TeX Live 2026.1 sources with kpathsea, HarfBuzz, FreeType, ICU, graphite2, TECkit, libpng, zlib, pplib and libpaper, compiled to WASM (`frontend/scripts/latex-engine/build-engine.sh`, host after TeXpresso's `wasm_host.c`) | TeX Live 2026.1 | XeTeX: MIT-style; kpathsea, graphite2, TECkit: LGPL-2.1 (the build script and pinned sources allow relinking); HarfBuzz: MIT; FreeType: FTL; ICU: Unicode; libpng, zlib: their own; TeXpresso host and fontconfig shim: MIT; emscripten runtime: MIT | `frontend/static/core/latex-engine/SHA256SUMS`, checked by `.github/workflows/latex-engine.yml` |
| **Patrick Hand** font, Latin subset (`frontend/src/lib/grading/fonts/`, from `@fontsource/patrick-hand`, unmodified): the handwriting of text marks on scans | 5.2.5 | SIL OFL 1.1 | bundled as a hashed build asset |
| **Liberation Sans** font, Regular and Bold (`frontend/src/lib/pdf/fonts/`, unmodified): letters beyond the standard PDF fonts in seating plan PDFs; metric-compatible with Arial and Helvetica | 2.1.5 | SIL OFL 1.1 | bundled as a hashed build asset, loaded only for the export |
| **mhchem**, **chemgreek**, **simplekv** (LaTeX, `backend/latex-assets/sty/`, unmodified from CTAN; vendored since before the server's TeX Live) | mhchem 4.10, chemgreek 1.1a, simplekv 2025/06/15 | LPPL 1.3c | served with the other LaTeX assets (manifest SHA-256) |

*Integrity verification is scaffolded but not wired in.* `fetchAndVerifyWasm()` exists in `#lib/crypto/sri.ts` but is not called from any loader; `static/sri-manifest.json` declares `"enforced": false` with every hash still a placeholder. The Argon2 module that derives every encryption key is therefore loaded unverified today. `opencv.js`, previously listed here, is not a dependency of the current codebase (zero references under `frontend/src`) and has been removed from this table.

---

## 2. Frontend JavaScript Libraries

Runtime (shipped) dependencies from `frontend/package.json`:

| Library | Version | License | Purpose |
|---|---|---|---|
| **SvelteKit** | 3.0.0 | MIT | Static application framework (Svelte 5, runes) |
| **Dexie.js** | 4.0.0 | Apache 2.0 | Typed IndexedDB wrapper, primary encrypted local store |
| **fflate** | 0.8.2 | MIT | High-performance DEFLATE compression in workers |
| **qrcode** | 1.5.3 | MIT | QR code data URL generator |
| **pdfjs-dist** | 6.1.200 | Apache 2.0 | PDF rendering and annotation extraction; worker bundled from own origin (`#lib/pdf/pdfjs.ts`) per the CSP, not loaded from a CDN |
| **pdf-lib** | 1.17.1 | MIT | Client-side PDF generation/manipulation |
| **@pdf-lib/fontkit** | 1.1.1 | MIT | Embeds TrueType fonts into pdf-lib documents (seating plan PDFs) |
| **Tailwind CSS** | 4.3.3 | MIT | Utility CSS, build-time only |
| **Font Awesome Free** (`@fortawesome/free-solid-svg-icons`, `@fortawesome/fontawesome-svg-core`) | see `package.json` | Icons CC BY 4.0, code MIT | UI icons, imported per icon and embedded as SVG paths; no font or script is loaded. Attribution is in `frontend/static/third-party-notices.txt`, linked from the footer |

### Design language

The interface follows the **Artemis** design language of TUM AET (MIT licensed) as an acknowledgement of its look and feel. The tokens in `frontend/src/app.css` are re-implemented from the published UI kit; no Artemis code is copied or shipped.

---

## 3. Backend Python Packages

| Package | Version | License | Purpose |
|---|---|---|---|
| **FastAPI** | 0.111.0 | MIT | Web API framework |
| **SQLAlchemy** | 2.0.0 | MIT | Async ORM & database interface |
| **argon2-cffi** | 23.1.0 | MIT | Argon2id password hashing |
| **PyJWT** | 2.8.0 | MIT | Secure JWT encoding & decoding |
| **TeX Live** | 2026 (pinned snapshot) | Various free licenses, LPPL predominant ([overview](https://tug.org/texlive/copying.html)) | XeLaTeX and packages installed in the backend image; run without shell escape and with restricted file access |

---

## 4. Related documents

- `legal_audit_dsgvo.md` §5 — authoritative statement on the unenforced-SRI risk and the open dependency advisory (Vite, GHSA-4w7w-66w2-5vf9)
- `dpia_art35.md` R8 — SRI risk rated in the DPIA risk table
