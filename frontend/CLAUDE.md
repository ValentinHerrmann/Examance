# Frontend conventions

Loads when working under `frontend/`. Cross-cutting rules are in the root `CLAUDE.md`; the long forms of the rules below are in `docs/dev/ui_shell.md` ("Frontend rules moved out of `frontend/CLAUDE.md`").

SvelteKit 3 on **Svelte 5 (runes only, no legacy syntax)**, TypeScript 6, Vite 8, Tailwind v4, `adapter-static` → `build/`. Kit config is in `vite.config.ts` (no `svelte.config.js`). Imports use `#lib/…`; worker URLs stay relative (`lib/workers/spawn.ts`). `dexie` is the encrypted IndexedDB cache (in hybrid mode also the home of results). `svelte-check --threshold error` stays clean. Build/CSP: `docs/dev/build_and_csp.md`.

## Components

- New components go in `src/lib/components/<feature>/`. Shared primitives live in `components/ui/` (list: `ui/index.ts`, import from `#lib/components/ui`). Loose files at the `components/` root are legacy; don't copy them.
- **Reuse map:** before writing a helper, component, dialog or flow, grep `docs/dev/reuse_map_frontend.md`; add every new shared part there.
- Raw exports, graded PDFs, strokes and the other single-owner helpers: reuse map and `docs/dev/ui_shell.md` "Raw exports". Reuse them, don't fork.
- Routes hold data loading, handlers and session state; components hold markup. The largest pages delegate whole flows to components opened through an exported `open()`. Wire with callback props (`onAction={handler}`, `bind:value` on `$bindable` props); no `createEventDispatcher`, `on:` directives, `<slot>` or `export let`. Form primitives (`TextInput`, `Textarea`, `Select`, `Radio`, `SuggestInput`) take DOM-named handler props (`oninput`, `onchange`, …) and compose them with their own.
- Prop-drilling exception: `src/lib/grading/gradingStore.ts` (leaf grading components subscribe directly).

### Runes rules that protect storage behaviour

- Side effects are `$effect.pre` blocks that read their trigger names first and run the body in `untrack(…)`; otherwise a load/save re-fires whenever anything it reads changes. Keep existing guards (`loadSeq`, `loadedFor`, …); a load keyed by a route param guards every await through `utils/loadGuard.ts` (`createLoadGuard`) and clears the previous id's data at once.
- A `$derived` over a store (`$derived($store.x)`) changes synchronously on `set`: compute a target index once, never re-read the derived after setting it (#85: Next saved MC rows onto the wrong student).
- Put `$effect.pre` blocks at the end of the instance script: they run synchronously where declared, so one above a `let` it touches throws a TDZ error.
- Records and collections that reach repositories, Dexie, stores, workers or crypto are `$state.raw` and updated by reassignment (`arr = [...arr, x]`). A deep `$state` Proxy breaks `structuredClone`/IndexedDB/`postMessage` and identity checks. Deep `$state` is for primitives and local edit buffers only; pass those on as `$state.snapshot(x)`.
- `onwheel`/`ontouch*` are passive in Svelte 5. A handler that calls `preventDefault()` needs a non-passive listener (see `ZoomableImage`, `grading/scanZoom.ts`).

## Design system (Artemis look, tokens re-implemented, no code copied)

- Inline Tailwind utilities in markup; a `<style>` block only for what utilities cannot express. Never add a `.css` file (only `src/app.css` and `routes/+layout.css`).
- Tokens live in `@theme static` blocks in `src/app.css` (light plus dark override). Use the token utility (`bg-surface-raised`), never a raw hex or Tailwind shade; widths `max-w-form|narrow|medium|wide|page`; z-index through `--z-dropdown`/`--z-modal`/`--z-toast`. Light/dark via `<html data-theme>` (`lib/stores/theme.ts`). Tinted areas have their own tokens (`surface-nav`, `surface-bar`, `table-head`, `stat-strip`, `quiet`); panels lying over content use `rounded-float` and `shadow-md`. Look, bans and voice: `/.ux-profile.md`.
- **Never use a fill colour (`primary`, `danger`, …) as text colour;** use `accent` / `*-fg`. No emoji/glyph chrome: icons through `ui/Icon` (FontAwesome, plus the few it lacks in `ui/customIcons.ts`, e.g. `faCropRotate`), common verbs from `ui/actionIcons`. Variant maps hold literal class strings so Tailwind sees them. `PageShell` is the one page root.
- Every dialog goes through `Modal` (sizes `small|medium|large|full` + `tall`, `cover`; backdrop click off by default; container variants `@md:`/`@xl:` inside; inline errors via its `error` prop). Tables: `.data-table` in `TableScroller`. Overview lists: extend `ui/FilterLayout` & co., don't fork. Details: `docs/dev/ui_shell.md`.
- **Calm pages:** badge colour only for states (shared, update, done, flagged), facts (class, subject, points, version) are `secondary`; no fact twice on one card; no card inside a card; key figures in one `ui/StatStrip`; no subtitle that only describes the page. Three heading levels: page `text-2xl`, card `text-lg`, inside a card `text-base`, all `font-semibold`.
- **One lead per page:** one filled button per screen and state (exam steps: `filledButton()`); one block leads each page, equal cards only for equal things; rare actions sit behind a button (`docs/dev/ui_shell.md`).

## Responsive and app shell

- **Mobile-first, always.** Unprefixed classes describe the phone; `sm:`/`md:`/`lg:`/`xl:` add back; default breakpoints only. Never `max-[900px]:`, `max-md:` or a raw `@media` in component code. Every grid/flex child that can hold wide content needs `min-w-0`.
- **No sliver scrolling:** a page either fits `.app-main` or scrolls by real content (≥120 px). Measure at real browser heights (1735×950, 1920×950); fix a sliver in the page, never in the threshold. `layout.spec.ts` checks every route.
- `lib/stores/viewport.ts` is only for behaviour changes on narrow screens; anything visual is a breakpoint variant. Touch targets ≥44px via `pointer-coarse:`.
- Shell: `.app-main` is the only scroller; never `overflow: hidden` on the layout, never a second `100vh`/`100dvh`, never `min-h-full`/`h-full` on a page root (centred pages use `PageShell center`).
- Exam step pages, navbar, drawer, target devices, shell details, E2E: `docs/dev/ui_shell.md` and `docs/dev/multi_sheet_exams.md`. Re-measure the header at 320px after adding a control.

## i18n (German / English)

Typed catalogs under `src/lib/i18n/`.

- `de/<ns>.ts` is the **source of truth** (`export const <ns> = {...} as const`); `en/<ns>.ts` is typed `Translations['<ns>']` so a missing key fails `svelte-check`. A new namespace goes into both `de/index.ts` and `en/index.ts`.
- Markup `{$t("ns.key", { name })}`; plain `.ts` and `askConfirm`/`askText`/`tellUser` messages: `translate("ns.key")`; runtime-composed keys `tOptional`/`translateOptional`. Never native `alert`/`confirm`/`prompt`: use `stores/appDialogs.ts` (only the `navigationStore` leave guard stays native).
- Plurals: `{count|Abgabe|Abgaben}` picks the first form for exactly 1, verbs included; never "(n)" and never two keys. No em dashes, no emoji, "und" instead of "&" (`tests/uiTexts.test.ts`, `docs/dev/i18n_terminology.md`).
- Only the active catalog is loaded (#422): `await setLocale()`, and `await loadLocale(lang)` before any `translateIn(lang, …)`.
- Exam/PDF output is deliberately **not** translated (`Schulaufgabe.sty` captions, `\begin{Aufgabe}`, `\Loesung*`, German seed defaults). Legal pages: German is binding, never machine-translate `en/legal.ts`; the operator identity comes only from `VITE_LEGAL_*` build variables. Details: `docs/dev/ui_shell.md`.

## Exams and MC

Model, versions, groups, `PATCH /exams` wholesale replace, junction-row group membership, exam pages: `docs/dev/mc_model.md`, `docs/dev/exam_versions.md`. Never render the per-version link lists in a keyed `{#each}`; merge onto the stored junction record (a `put` that omits `mcGroupId`/`subIndex`/`versionId` dissolves the group).

## LaTeX (details: `docs/dev/latex.md`; read it before touching a `.sty` file, `compiler*.ts` or a document builder)

- Reuse `prepareExamSources` (`lib/exam/examPreview.ts`) and `buildExerciseDocument`; document builders, API mappers and the bridge modules stay pure (no store, Dexie or API-client import; list in `latex.md`).
- Part exercises, fixed scores, AFB and competencies are `.sty` macros, read and written only through `lib/latex/exerciseStructure.ts` (no DB columns).
- Builders mark exercise bodies (`markSource`); marked LaTeX never leaves the app or reaches a hash (`stripSourceMarkers`).
- User packages only through `withPackages` (`lib/latex/packages.ts`, mirrored in `backend/app/services/latex_packages.py`); never add `\usepackage` lines to a builder.
- Compiles go through `compileWithCache`, never `compileLatex` directly and never a new worker; server compile polling, resource staging, engine build: `latex.md`.

## Gotchas

- **API origin only from `apiOrigin()` / `apiUrl()`** (`lib/api/origin.ts`, #198): the build's `PUBLIC_API_URL` (`npm run build` stops without it), `https://api.<frontend host>` as fallback (same site: cookies are `SameSite=Strict`), this page's origin on loopback (Vite proxies `/api`). Never build an API URL elsewhere or add a server-address setting.
- **pdf.js only through `loadPdfjs()`** (`lib/pdf/pdfjs.ts`, legacy build; supplies `wasmUrl` or JBIG2/JPX layers render blank); never import `pdfjs-dist` directly.
- **iPads have no `deviceMemory` and a hard per-tab canvas cap.** Ask `lowMemoryDevice()` (`lib/hardware/detect.ts`); free dropped canvases with `releaseCanvas()` (`utils/canvas.ts`).
- **QR decoding loads ZXing's WASM from our origin** (`setZXingModuleOverrides`, `lib/workers/qrWorker.ts`); the default jsDelivr fetch is blocked by the CSP and the scanner then silently finds no QR code.
- **A swallowed API error still opens the global HTTP error modal.** Pass `silentError: true` where there is a local fallback, an offline-queue fallback or an expected 409; flows that report their own outcome wrap their work in `collectHttpErrors()` (`stores/httpErrorStore.ts`).
- **Repository list reads throw on a failed server read.** Never turn the error into `[]`/`null`: display callers show the error state, integrity callers (archive, export, erasure, mover, conflicts) let it propagate.
- **A student save replaces the whole sealed record.** Scan ingest merges onto the existing row (`mergeScannedStudent`); any new writer of student rows must merge the same way.
- **Pseudonyms only through `crypto/pseudonymKey.ts`** (#177): `keyFromRaw(examId, raw)` / `pseudonymFor()` for fresh input, `joinKey(row)` for stored rows. Never hash or re-key a stored `pseudonymHmac`; the raw value lives only in the sealed payload.
- **Every ciphertext goes through a codec with AAD** (#178): `encryptX`/`decryptX`; scans and annotations `sealScan`/`openScan`/`sealAnnotation`/`openAnnotation` (`db/dbEncryption.ts`), bound to the submission id (mint the id before sealing). No bare `encrypt`/`decrypt` of record data; shared pure core `crypto/recordCodec.ts`.
- **Never re-encrypt a record that failed to decrypt** (`decryptFailed`, `lib/db/decryptGuard.ts`; `encryptX()` throws via `assertEncryptable()`). Every vault-table write takes `encryptX()` output; prefer the repository `save()`.
- **`sessionStore.unlock()` is async; always `await` it** (keys are sealed under the tab's wrapping key, `crypto/sessionWrap.ts`, `docs/dev/session_key_wrap.md`; never store a raw key). Routes `await awaitSessionReady()` before touching the vault. After unlock call `openWorkspace()`.
- **Admins never see teaching routes or call teaching endpoints** (#58, see `backend/CLAUDE.md`); shared layout or background code that calls them skips admins (`openWorkspace()` state `admin`, never `ok`).
- **Every write of exam-scoped data calls `emitExamChanged(examId)`** (`stores/examChanges.ts`, #414): the exam sidebar reloads after one, and on a page change or tab return only when its data is over 60 s old. Submission list reads carry no scans or annotation layers unless asked (`SubmissionListOpts`); the dashboard and `/exams` read `GET /exams/summaries`, never the full `GET /exams` (`docs/dev/ui_shell.md`).
- **Per-exercise scores go through `scoreRepository`**, never `db.exerciseScores` directly (storage mode); no plaintext `score` column (score, `selectedOptions`, `omrMeta` sealed together).
- **Grading never clears an OMR-read MC score row** (it drops the question from the MC check queue); MC answers change only in the MC check. The unsaved-changes prompt keys on `gradingStore.isDirty`. The grade page writes annotations only for the submission they were loaded for (`gradingStore.strokesSubmissionId`).
- **Map exercise API payloads only through `mapApiToExerciseRecord`** (`lib/exercise-library/exerciseMapping.ts`); hand-rolled field lists drop fields.
- **Import never writes before it has decrypted and resolved conflicts** (`decryptArchive()` then `applyArchive()` under the live session key); never call `sessionStore.unlock()` with the archive key.
- **Offline queue** (`services/offlineQueue.ts`) takes only transient failures via `enqueueOrThrow()` (network, 5xx, 408, 429); any other 4xx is rethrown. Storage only through `services/queueStore.ts` (`docs/dev/offline_queue.md`).
- **Shared exercises never enter the own library, Dexie or an exam** (copy via `POST /exercises/{id}/copy`; `docs/dev/exercise_sharing.md`).
- **A send never replaces a student's result link;** only a revoke ends one (`docs/dev/result_sharing.md`).
- **Deletes go to the trash:** one UI action = one `newTrashGroup()` (`docs/dev/trash.md`).
- **Grading input** (pen/finger routing, palm guard, scratch-out, undo): `docs/dev/grading_by_exercise.md`. **Small features** (example data, posters, maintenance notices, "What's new"): `docs/dev/ui_shell.md`; never fetch release notes or posters from GitHub at runtime (`tests/cspHeaders.test.ts`).
