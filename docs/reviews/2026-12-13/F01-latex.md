# F01 review: frontend/src/lib/latex/ (non-test files)

## Coverage

All paths below are under `/home/user/Examance/frontend/src/lib/latex/`. Every file was read to the end except where noted.

- Top level: assets.ts 53, clickToSource.ts 402, compileCache.ts 373, compileError.ts 46, compileLog.ts 53, compileStore.ts 109, compiler.ts 455, compiler.worker.ts 187, diff.ts 354, documentBuilder.ts 74, downloadProgress.ts 12, drawnPages.svelte.ts 95, errorHelp.ts 361, exercisePreview.ts 95, exercisePrompt.ts 103, exerciseStructure.ts 322, highlighter.ts 60, llmContext.ts 100, logo.ts 235, mcOptions.ts 176, packageMessages.ts 54, packageSettings.ts 90, packages.ts 467, pdfPreview.ts 18, preload.ts 41, previewQueue.ts 84, previewSync.svelte.ts 135, printedText.ts 121, quickInsertLogic.ts 58, quickInsertMacros.ts 306, resources.ts 177, scoreParser.ts 137, sourceMap.ts 90, texLog.ts 32.
- engine/: engine.ts 995 (all), host.ts 447, tree.ts 194, format.ts 40, synctex.ts 155, trace.ts 32, pdfStep.ts 6, pageHash.wat 19.
- engine/xdvRender/: content.ts 220, draw.ts 95, fonts.ts 236, pageDrawer.ts 199, pdfObjects.ts 231, renderer.ts 63, specials.ts 169, xdv.ts 273.
- inlineEdit/: glyphMap.ts 273, textMap.ts 59.
- Skimmed for structure only, as instructed: subjectSnippets.ts 717 (data table), engine/templateFiles.json 261 (path list, first lines).
- Cross-slice code read to verify findings: `backend/app/services/latex_score.py`, `lib/exam/examDocument.ts` (header interpolation), `lib/stores/capabilities.ts`, `lib/repositories/exerciseResourceRepository.ts` (collectForCompile), `lib/utils/parseDecimal.ts`.

Not re-reported, as you told me: the silent server fallback in compiler.ts (`compileMapped` / `fallBackToServer`).

## Findings

1. **medium** — Security/privacy finding, tracked in a private security advisory (A16).

### 2. medium · correctness (frontend/backend divergence) · CONFIRMED
`backend/app/services/latex_score.py:9-25` vs `scoreParser.ts` / `exerciseStructure.ts`: the server's `parse_exercise_score` is a much weaker parser than the client's `parseExerciseStructure`.
- Server: no comment masking, no `\FestePunkte{N}`, no `\begin{Teilaufgabe}[N]` fixed part scores, no decimal comma; the override regex is only `\begin{Aufgabe}[\d.]+]`.
- The server overwrites `max_points` from it on create (`exams.py:286`, `library.py:149`), update (`library.py:245`), new version/variant (`library.py:272,313`) and sharing (`exercise_sharing.py:602`).
- Scenario: an exercise using `\FestePunkte{6}` or parts with fixed scores is stored with max_points computed from `\BE` count only, often 0 or a wrong total. The client UI shows `parseExerciseScore(latexBody) || ex.maxPoints` (ExerciseList.svelte:81, ExercisePreviewDrawer.svelte:26), so the two sides disagree on the total. Anything reading the server `max_points` (score scales, statistics, gradebook) is wrong. A commented-out `\BE` is also counted server-side.
- Fix: one parser. Either the client sends the computed `max_points` and the server trusts it with a range check, or port `exerciseStructure.ts` semantics to Python with a shared fixture test.

### 3. medium · correctness (stale cache) · CONFIRMED
`compileCache.ts:62-90` (`computeCompileContentHash`): for server compiles the hash covers only `resourceExerciseIds`, not the resource bytes.
- Why: `collectForCompile(..., needBytes=false)` returns ids only for non-staged exercises on the server engine (exerciseResourceRepository.ts:263-267, examPreview `needBytes = local`). The server then loads the files itself.
- Scenario: a teacher replaces an image (same filename) on an exercise. The exam or exercise LaTeX and ids are unchanged, so the hash is unchanged and `compileWithCache` returns the old PDF. The stale PDF also survives reloads, because `compileStore.ts` persists it sealed in IndexedDB. `invalidateOwner` is only called on delete (exerciseRepository.ts:83, examRepository.ts:241), never on resource add/replace/delete (exerciseResourceRepository.ts has no invalidation).
- Fix: call `invalidateOwner('exercise', id)` on resource changes, and for exam slots too (exam slots depend on member exercises), or fold a server-side resource version (updated_at/sha list) into the hash.
- Related, low: the 'server' hash has no server TeX Live or assets version. A persisted server PDF survives a backend image update until `frontendVersion` changes.

### 4. medium · correctness · PLAUSIBLE (needs runtime check)
`engine/format.ts:37-40` and `host.ts:231`: the format key is `tree.version + assetsDigest + wrapper + preamble`. It lacks the XeTeX engine build (the `xetex.wasm` checksum in `SHA256SUMS`).
- Formats are persisted across sessions in IndexedDB (`compiler.worker.ts` `formatCache`, up to 8). After a frontend release that rebuilds the engine without a TeX Live tree or asset change, an old binary `.fmt` is loaded by a different `xetex.wasm`. Expected result: "Fatal format file error", or worse a corrupt run. It is reported as a `LatexCompileError` (document error), not `engineFailed`, so there is no recovery and no rebuild until the tree version changes or the DB is cleared.
- Fix: put the xetex.wasm hash from `ENGINE_SUMS` into the key. Also retry once without the cached format when a run with a loaded format fails with a format error.

### 5. medium · correctness/privacy · PLAUSIBLE (needs runtime check)
Compile-error line numbers are not corrected for the format wrapper.
- With a format, main.tex is `withFormat(...)`, which adds `FORMAT_LINE_SHIFT` (4) lines before the body. `synctexLineShift` is applied only to SyncTeX (clickToSource.ts:72,247,260). The `l.<n>` lines in the TeX log are used unshifted by `withSourceLocations` (compileError.ts:29-30), `annotateLog`, `errorHelp.excerptFor` and `redactHeaderFields` (errorHelp.ts:192-203). The server path shifts nothing in the log either (texrunner.py:429 only exports the shift for SyncTeX).
- `mapLine(map, n, echoed)` then checks `source.includes(probe)`, so most body errors lose their exercise/line label. A bare `l.<n>` (empty echo, `probe` falsy) is accepted and mapped to a line 4 too early.
- Privacy side effect: `redactHeaderFields` compares `l.<n>` against header line numbers of the unshifted source, so the echo of an error inside `\Lehrernachname{...}` / `\Info{...}` is not redacted by line. Only the value-based replace remains, and TeX truncates and wraps echoes, so partial teacher/class text can reach the clipboard prompt.
- Fix: un-shift `l.<n>` in the log (engine and server) when a format was used, e.g. subtract `synctexLineShift` in `withSourceLocations` and `redactHeaderFields`. Please verify with a real failing compile first.

### 6. low-medium · memory growth · CONFIRMED by code
`engine/host.ts:250` / `tree.ts:156`: every distinct preamble's dumped format is added with `rt.tree.add(path, fmt)` into `LazyTree.extra` and never evicted.
- `MAX_FORMATS = 8` limits only IndexedDB. Changing layout options, packages or font size makes a new preamble, hence a new format (about tens of MB each) pinned in the worker for its lifetime. `LazyTree.bytes` also holds every TeX Live file fetched. `failedFormats` is a small unbounded Set.
- Fix: LRU-evict `extra` formats; keep the current session's.

### 7. low · robustness · CONFIRMED
`compiler.worker.ts:153-187`: the serial `queue` chain has no rejection isolation outside the compile body.
- `queue = queue.then(() => host().setAssets(data.files))` rejects if setAssets fails (malformed `files`, digest failure). Every later `queue.then(...)` skips, so the worker never answers again until the 5-minute timeout discards it.
- A malformed `null` message hits `req.session` in the catch and throws inside the async fn, wedging the chain the same way.
- Fix: `queue = queue.then(fn).catch(log)` for all branches, and guard `data` being null.

### 8. low · correctness · CONFIRMED
`exerciseStructure.ts:57-59` `maskComments`: the regex `(^|[^\\])%` treats `\\%` (line break followed by a comment) as an escaped percent.
- Scenario: a tabular row `a & b \\% \BE` keeps the commented `\BE` counted. `scoreParser.ts` `scanLatexArgument` and `mcOptions.ts` `mapComments` handle backslash parity correctly, so there are three comment scanners of differing quality.
- Fix: one comment-masking helper (keeper: `mcOptions.mapComments`, already linear and parity-correct) reused by `exerciseStructure.ts`; fold in `printedText.ts:41` and `packages.ts` `COMMENT`.

### 9. low · correctness · CONFIRMED
Score 0 is treated as "no score" by callers.
- `ExerciseList.svelte:81` and `ExercisePreviewDrawer.svelte:26` use `parseExerciseScore(...) || ex.maxPoints`. An exercise fixed at 0 (`\FestePunkte{0}`, `[0]`) shows the stale stored maxPoints.
- `parseDecimal` also accepts a sign, so `\FestePunkte{-3}` yields a negative total; `exerciseStructure.ts` does no range check.
- Fix: `parseExerciseScore` returns `number | null`, and callers use `??`; clamp at 0.

### 10. low-medium · performance · CONFIRMED by code
`diff.ts:248-255` `computeSideBySideDiff` computes a full Levenshtein (`stringSimilarity`, O(len²)) for every line pair, N·M·L² in total, synchronously on the main thread.
- Two 400-line exercise versions of about 80 chars is roughly 1e9 operations, so the resync / contribution diff dialogs freeze.
- Fix: strip identical prefix/suffix first, short-circuit with an exact-line Map (patience diff), cap candidates to a band around the diagonal, or run in a worker.

### 11. low · memory · PLAUSIBLE
`host.ts:368-374` `toPdf` creates a fresh `TexEngine` plus a new wasm instance (128 MB+ initial linear memory) per compile, and `engine.runFull` instantiates anew each full run (engine.ts:167).
- This relies on GC to reclaim wasm memories. During rapid live-preview compiles, garbage instances can pile up before GC, which is a risk on iPads (the project's low-memory case).
- Fix: keep one xdvipdfmx instance per runtime and reset it. Also, `stdout` and `trace` (engine.ts) are unbounded within a run.

### 12. low · correctness · PLAUSIBLE
`compileCache.ts:353-373`: there is no in-flight de-duplication.
- Two concurrent server compiles of the same slot (server compiles are not queued, only local ones are) can finish out of order. The older result then overwrites `setCached`/`persist` with an older hash, so the next lookup recompiles.
- `previewQueue.enqueue` drops only queued tasks with the same id, not running ones (previewQueue.ts:64-65).
- Fix: keep a per-slot promise map keyed by slot+hash.

### 13. low · correctness (rendering) · PLAUSIBLE
`drawnPages.svelte.ts:65` and `:72` call `bitmap.close()` on the previous page bitmap while a viewer may still hold it from the previous `pages` array. Drawing a closed ImageBitmap throws or draws nothing.
- Related: one further item is tracked in a private security advisory (A16).
- Fix: close old bitmaps after the viewer swapped.

### 14. out of slice, medium · LaTeX injection · PLAUSIBLE
`lib/exam/examDocument.ts:81-93` interpolates `exam.infoText`, `fach`, `lehrernachname`, `testart`, `klasse` (`examCourse`), `nr` and `printedDatum` unescaped.
- `versionLabel`, `extraNotes` and exercise titles do go through `escapeLatex` (`scoreParser.ts`).
- If these header fields are plain text in the UI (only `infoText` is documented as raw LaTeX), a teacher name like "Müller & Söhne", a `_` or a `%` breaks the compile (`%` swallows the closing brace). Fork/shared exams carry such fields to other accounts, where they run in the recipient's engine; the WASM sandbox has no shell and `-no-shell-escape` is set, so the impact is breakage rather than escape.
- No student data (names, pseudonyms) enters any `lib/latex` document builder (checked by grep), so the focus question about student names is clean in this slice.
- Fix: decide per field whether it is raw LaTeX; escape the plain-text ones and document it in `docs/dev/latex.md`.

### 15. low · privacy/logging · CONFIRMED
- `compiler.ts:449` `console.error('Server compilation LOG error:', log)` dumps the full TeX log, including echoed source lines (header lines with teacher/class text).
- `compileCache.ts:315` `explainMiss` logs 80 chars of exam LaTeX around the first change (`console.info`).
- No student data is involved, but exam content reaches the console. Log only the engine and the error code.

### 16. low · rule violations (i18n and comments)
- Hard-coded English user-facing strings: `compiler.ts:257,259,261,274,440-441,446` ("The browser LaTeX engine …", "LaTeX Compilation failed: …", "no response from the server"); `resources.ts:69,90,103-117,126-142` (ResourceError messages, `SVG_REJECTION_MESSAGE`) surfaced to teachers. CLAUDE.md requires `translate()`. Worker/error-code strings that are developer-facing are fine.
- Multi-line doc comments where the project wants one line: compileCache.ts header (line 1) and JSDoc at 52-54, 59-61, 122-124, 183-185, 198-200, 211-213; plus two stacked doc comments at compileCache.ts:15-16 (the first belongs to `draft`, not the type) and engine.ts:550-551 (orphan comment above `lookup`).
- Stale comment: `scoreParser.ts:25` says it "mirrors `escape_tex` in backend/app/services/latex.py"; no such function exists (`grep escape_tex backend` is empty).
- `escapeLatex` does not escape newlines (a blank line in a title would end the paragraph inside `\begin{Aufgabe}{...}`); `markSource` collapses whitespace but the `Aufgabe` title path does not.

### 17. nit · reuse/dead code
- Byte-array equality implemented four times: `host.ts:152 sameBytes`, `resources.ts:147 bytesEqual`, `logo.ts:210 sameBytes`, and `lib/services/pseudonymRekey.ts:120`; `trace.ts` has `sameRange` too. Keep one helper (suggest `#lib/utils/bytes`).
- Exported but unused outside tests: `compileCache.getCompileCacheStats`, `invalidateSlot` (only tests/compileCache.test.ts), `fontIndexOf` / `scaleFixWord` (exports only for tests).
- `pdfPreview.ts:4` `bytes.buffer as ArrayBuffer` ignores `byteOffset`/`byteLength`. Latent for any subarray view; use `new Blob([bytes])`.
- `compiler.ts`: `compileQueue: Promise<any>` and `catch (err: any)` (`compileOnServer`).

## Clean (checked, no defect found)

- compiler.worker.ts message handling and origin trust: a dedicated worker only receives messages from its creator; `tree-request` paths are validated in the worker against the manifest (`LazyTree.fetchOne` throws for names not in the manifest), then URL-encoded per segment on the main thread (`answerTreeRequest`); `inflateAndVerify` checks gunzipped engine files against the SHA256SUMS bundled into the worker build, so a tampered served `.gz` never runs.
- Engine selection: every compile site found by grep (`examPreview.ts`, `layoutSample.ts`, `omrTemplatePrep.ts`, `exerciseExport.ts`, `solutionPreview.svelte.ts`, `ExamMergePreview`, `ExerciseChangeTabs`, `previewQueue`) goes through `effectiveLatexCompilation()`; `fallBackToServer` honours `featureEnabled('server_latex')`; `exercisePreview` receives `useLocal` from callers. Only `compileWithCache` is used; `compileLatex` is called only from compileCache.ts.
- engine.ts (read in full): WASI errno/sign conventions, writes confined under `/work`, path normalisation (`..` popped, no escape from virtual FS), `emscripten_system` returns -1, checkpoint XOR layers/thinning/restore bookkeeping, `writeOut` copy-on-write against frozen checkpoints, memory budget `goFull`, longjmp handling. No correctness defect found beyond item 11.
- host.ts: pass loop, aux feed, stale-seed retry from scratch, session LRU (`maxSessions`), `bundled` assets never overridden by resources, drawn-page events not emitted for failed runs.
- compileStore.ts: sealed at rest with AAD bound to the slot key (`sealCompiledPdf`), eviction uses index keys only, cleared by `clearCompileCache`; invalidation-sequence guard prevents write-back after delete/lock.
- Escaping: `escapeLatex` covers `\ & % $ # _ { } ~ ^`; `latexArgument`/`scanLatexArgument` handle comment-on-last-line and brace balance with correct backslash parity; `markSource` strips `|` and whitespace from ids and names. `highlightLatexToHtml` escapes every token before `{@html}`; `fence()` neutralises triple backticks; `redactHeaderFields` replaces personal field values.
- packages.ts `entryError`/`storedEntries` validate names, options (forbidden chars, balanced braces, length) and kinds for stored/account entries. Exercise-body entries skip the option checks but the body is already arbitrary LaTeX, so no privilege change.
- Parsers (`parseSynctex`, `parseProv`, `parseXdv`, `parseTfm`, `parseMap`, `parseEnc`): input is engine output; truncated input throws and is caught by `drawPages`' try/catch; no unbounded loops except item 1. `parseProv` `String.fromCodePoint` would throw on non-numeric input from a corrupt prov (engine-produced, ignored).
- PreviewSync/DrawnPages/previewQueue: runes use `$state.raw` for collections; `seq` guards stale click resolution; `setPdfGeneration` bounds its map; pdf.js docs LRU is bounded (4) and destroyed on eviction.
- Compile cache memory is bounded (150 MB, 40 entries, synctex/provenance counted in `sizeBytes`); `invalidatedAt` bounded at 200; worker format DB bounded at 8.
- Reuse: no second compile path or worker exists outside compiler.ts; `LazyTree`, `idb` and `formatCache` are single implementations.
