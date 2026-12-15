# F12 review: utils, exam lib, workers, hardware, help, home, modules, legal, domainMove, bulk, agents, maintenance, about, settings

## Coverage

All read top to bottom, none partial. About 7.0k lines in `frontend/src/lib/` (paths below relative to it), plus `app.d.ts` (15) and `version.d.ts` (22).

- **utils/ (44 files):** autosave 114, batches 8, canvas 6, compare 2, copyState 27, cspDiagnostics 31, cssVar 6, decodeText 8, dirtyClose 27, download 16, examLabel 87, examStats 26, expandSet 39, fillViewport 95, fitLabel 20, format 72, fullscreen 53, idle 15, keyedOnce 13, lazyMap 49, links 87, listFilter 98, listSections 122, listSort 85, loadGuard 10, longPress 121, parseDecimal 7, peekTimer 19, randomCode 11, recentValues 64, releaseNotes 127, resizeDrag 66, rosterLines 8, scrollLock 47, selection 33, serverBacked 7, storage 100, studentLookup 8, studentQr 160, submissionJoin 44, titleRowLayout 112, urlToken 13, withinTime 8, writeQueue 24.
- **exam/ (26 files):** examChecks 235, examChecksService 37, examContext 84, examCounts 34, examDocument 181, examHeader 83, examHeaderDiff 105, examItems 20, examMapping 218, examMergeChoice 49, examPreview 195, examProgress 88, examProposals 53, examStructure 182, layoutPresets 161, layoutSample 103, loadExam 191, mcGroupStaging 87, pageBreaks 32, pageCodes 94, printLayout 141, resultsInUse 25, saveExamLayout 57, sheetSketch 191, versionAssign 46, versionCompile 15, versionContent 102, versionPrint 46, versions 214, retention 7.
- **workers/ (5 files):** spawn 9, argon2Worker 26, qrWorker 43, pool 124, omrWorker 449.
- **Other dirs:**
  - hardware/detect 115, modules/modules 110, legal/operator 22, legal/retentionPeriods 46
  - domainMove/index 67, help/docsLink 13, help/topics 373 (lines 1-140 and 335-373 read; the rest is a data table of i18n keys)
  - home/homeData 260, settings/sections 12, about/posters 27, maintenance/text 39
  - agents/connectorSnippets 41, bulk/bulkEdit 43
- **Directly in `lib/`:** only `version.d.ts`.

Whole-repo greps for hand-rolled copies of each util are in the reuse section at the end.

## Findings

### 1. medium · correctness (timezone/retention) · CONFIRMED
`gdpr/retention.ts:11-18`, used at `home/homeData.ts:122` and `routes/exams/+page.svelte:217`
- **Defect:** `checkRetention("2026-12-13")` parses a date-only string as UTC midnight and calls the exam expired once `Date.now() >= that instant`. The server only treats it as expired when `retention_until < date.today()` (`backend/app/services/retention.py:127`).
- **Scenario:** on the retention day itself, from 00:00 UTC (01:00/02:00 CET), the home "retention" task and the exams list say "expired". The server has not erased anything yet. A teacher may follow the nudge and delete or extend it. `daysRemaining` is also off by one in local time (`ceil` of a UTC-midnight difference).
- **Fix:** compare local calendar days. Parse YYYY-MM-DD as local, or compare strings against `today()` from `courses/courseRoster`. Expired means `iso < today`. Add a test.

### 2. medium · correctness (data) · PLAUSIBLE
`archive/serverImport.ts:219-222` with `exam/examMapping.ts:216`
- **Defect:** `mapExamRecordToApi` sends the archive's own `retention_until`. The import only substitutes a default when the value is falsy. The server rejects any `retention_until < today` with 422 (`schemas/exam.py:16-27`).
- **Scenario:** a JSON archive of an exam whose retention date has passed (typical for old archives) makes the import POST fail. The flow gets stuck on exactly the archives a teacher keeps for restoring.
- **Fix:** in `serverImport`, treat a past date like a missing one: `if (!body.retention_until || body.retention_until < todayIso)`.

### 3. medium · correctness/privacy (retention) · CONFIRMED
`exam/examMapping.ts:119`
- **Defect:** a missing `retention_until` and `retentionUntil` is silently invented as now+365 days (UTC slice). A `createdAt` of `new Date()` and `compilationStatus: 'pending'` are invented the same way (lines 120-121).
- **Scenario:** any partial or old payload (a proposal header, a summary, an agent payload) becomes a full-looking record. When that record is saved through `mapExamRecordToApi` (line 216), it overwrites the server's real retention date with the invented one. This is also another `defaultRetentionUntil` bypass (known class) with a second hard-coded 365.
- **Fix:** leave it `undefined` or throw. Let the one `defaultRetentionUntil()` fill defaults only at create sites. Do not invent `createdAt`.

### 4. medium · correctness · CONFIRMED
`exam/examMapping.ts:122` vs the rest of `mapApiToExamRecord`
- **Defect:** `resultsPurgedAt` is read only as snake_case `raw.results_purged_at`. Every other field accepts both shapes (the function is documented as "API or stored camelCase").
- **Scenario:** a camelCase source (local mirror, archive, bridge) loses `resultsPurgedAt`. The kept-statistics rule (#238: never rebuild a purged exam's statistics) then loses its flag.
- **Fix:** `raw.results_purged_at ?? raw.resultsPurgedAt`.

### 5. medium · data loss on round trip · CONFIRMED
`exam/examMapping.ts:176-217` (`mapExamRecordToApi`), used by `archive/serverImport.ts:219`
- **Defect:** the mapper omits `step_checks`, `is_favorite` and `archived_at`. By design, `saveStepChecks` and `saveFlags` are separate endpoints. The importer does not call them.
- **Scenario:** an exam imported from an archive loses its hand-set print and MC ticks, its favourite flag and its archived state, although the record carries them and the server POST accepts `step_checks` (`schemas/exam.py:311`).
- **Fix:** have `serverImport` send `step_checks` (and call the flag endpoints), or state the loss. Also drop the "mapper is the one round trip" implication in its header comment.

### 6. medium · correctness (stale data) · PLAUSIBLE
`exam/loadExam.ts:82-88`
- **Defect:** when the server answers with zero exercises, the code skips `mirrorExercises` and, if Dexie still holds exercises, shows those (`target.allExercises = localExs`). The `mirrorExercises` comment right above says "a link the server dropped must not survive locally and reappear as a phantom exercise". Here exactly that happens.
- **Scenario:** the last exercise is removed on another device or tab. This device keeps showing the stale exercises. A following save (PATCH wholesale replace) can re-add them. Check why the empty case was exempted; if it was for locked or empty-mirror cases, restrict it to the offline fallback.
- **Fix:** trust the server's empty list: clear local links and exercises for the exam.

### 7. medium · robustness (workers) · CONFIRMED
`workers/pool.ts:192-201` (`terminate`) and `:133-138` (`dispatch`)
- **Defect:** `terminate()` clears `queue` and the workers but never rejects or resolves the queued or in-flight task promises. `dispatch()` after `terminate()` pushes to a queue that no worker will ever drain.
- **Scenario:** leaving the scan page while pages are being processed (`routes/exam/[id]/scan/+page.svelte:213`) leaves the awaiting pipeline hung forever (leaked closures, spinner or "processing" state that never ends, maybe an `await` inside a non-cancelled loop). No `messageerror` listener exists either.
- **Fix:** in `terminate`, reject all queued and in-flight tasks with an abort error and add a `terminated` flag so `dispatch` rejects at once. Listen for `messageerror`.

### 8. low · worker protocol · CONFIRMED
`workers/pool.ts:107-109`
- **Defect:** the pool registers a `'downgrade'` listener on the `PipelineMonitor` and never removes it, even though `off()` exists (`hardware/detect.ts:81`). `PipelineMonitor.on/off` also ignore their `event` argument.
- **Scenario:** a monitor that outlives pools keeps terminated pools alive and calls `downgradePoolSize` on them. It is harmless today but leaks per scan session.
- **Fix:** remove the listener in `terminate()`.

### 9. low · worker protocol/perf · CONFIRMED
`workers/pool.ts:178`
- **Defect:** `postMessage(task.request)` has no transfer list. Each page's `ImageData` is structured-cloned (15 MB or more at 200 ppi), while `grading/scoreBoxLayer.ts` transfers `imageData.data.buffer`. On iPads (per-tab memory cap) this doubles the transient memory per in-flight page.
- **Fix:** an optional `transfer(req)` function on the pool, used when the caller does not need the buffer afterwards.

### 10. low · correctness · PLAUSIBLE
`workers/omrWorker.ts:339-346`
- **Defect:** when the answer key lacks the exercise (e.g. it was removed from the exam after template prep), `questionType` defaults to `'mc'` and `score` to 0, and `confidence` can be `'high'`. A `'high'` zero then looks like a sure "nothing ticked" reading.
- **Fix:** flag these as `'ambiguous'` or `'failed'` when `answerKey` is undefined, or skip them.

### 11. low · quality (layering) · CONFIRMED
`exam/examProgress.ts:1`, `exam/examProposals.ts:92`, `modules/modules.ts:3`
- **Defect:** pure `lib/exam` and `lib/modules` modules import from `components/` (`layout/examNavItems`, `exercise-library/ContributeModal.svelte` type) and from `utils/links`, and `modules.ts` imports a type back from `utils/links`. The bridge-purity rule (examContext and examMapping are "pure for the agent bridge") is only kept by luck.
- **Fix:** move `ExamStep` and the step lists into `lib/exam/steps.ts`. Move `ExamContributeView` to a `.ts` types file.

### 12. low · LaTeX robustness · PLAUSIBLE
`exam/examDocument.ts:82-93`
- **Defect:** `\Info{}`, `\Fach{}`, `\Lehrernachname{}`, `\Testart{}`, `\Klasse{}`, `\Datum{}` and `\Nr{}` interpolate the raw fields. `infoText` is LaTeX by design (the layout sample uses `\rule`). `fach`, `testart`, `nr`, `lehrernachname` and `course` are plain-text inputs with `maxlength`.
- **Scenario:** a subject such as "Chemie & Physik" or "R&D", a teacher name or number containing `%`, `#`, `_` or `}` breaks the compile or comments out the rest of the line. Only `versionLabel` and the notes are escaped. No sandbox issue: `openin_any = p` and `shell_escape = f` in `texmf.cnf`. A shared exam from another account carries such text into the recipient's compile, so it is a robustness and DoS-of-own-compile matter rather than a file read.
- **Fix:** `escapeLatex` for the plain fields (or validate on input). Leave `infoText` raw.

13. **low** — Security/privacy finding, tracked in a private security advisory (A09).

### 14. low · correctness (dates/timezones) · PLAUSIBLE
- `utils/format.ts:23-27`: `formatDate("2026-08-19")` parses a date-only string as UTC and prints with `toLocaleDateString` in local time. Browsers west of UTC show the previous day. Fine for CET users; it matters for `retentionUntil` and `datum` ISO values shown through `$fmt.date`. Fix: parse date-only strings as local (`T12:00:00`), as `homeData.weekEnd` does.
- `exam/examMapping.ts:119`, `repositories/examRepository.ts:185`, `routes/exams/+page.svelte:279`: `Date.now()+365*86400000` sliced as UTC makes the "today" boundary UTC, not local. Use the single `defaultRetentionUntil` (known class) and make it local-date based.
- `domainMove/index.ts:56` and `utils/listSections.ts:19`: these use local dates consistently. OK.

### 15. low · logic · CONFIRMED
`utils/examLabel.ts:67-76`
- **Defect:** `parseDurationMinutes` multiplies a float by 60 (`1.1 * 60` is 66.00000000000001) and then requires `Number.isInteger`. "1,1 Std" and "0,7 h" fail and stay in the date text. Only affects legacy-import conversion.
- **Fix:** `Math.round(x * factor * 1e6) / 1e6`, or work in tenths.

### 16. nit · quality
- `exam/examChecks.ts:113`: `byCodeUnits` is a verbatim duplicate of `utils/compare.ts:2` `compareCodeUnits`. Use the keeper.
- `exam/examChecks.ts:67` `fingerprint` (cyrb53) is the second non-crypto hash next to the one in `grading/exercisePass.ts`. See the helper-consolidation notes; `Math.imul` appears in exactly these two files.
- `utils/format.ts:67-72` `formatBytes`: `1023.9 KB` prints "1024 KB". It is not locale aware (decimal point), unlike the rest of the file. It is the only byte formatter I found.
- `utils/expandSet.ts:34`: `open()` uses `this.toggle`. It breaks if destructured.
- `utils/storage.ts:1`: the doc comment still mentions the "local vault", which is gone.
- `domainMove/index.ts:332`: an orphan doc comment ("Host of the new address") sits above the wrong function. Also `showsOldAddressPasskey` is defined between them.
- `hardware/detect.ts:15`: the comment says "11-byte" but the array has 15 bytes.
- `utils/recentValues.ts:6`: the unused parameter `_fieldKey` of `cleanRecentValue` makes it an identity wrapper of `trim()`.
- `legal/retentionPeriods.ts:1`: the `import` sits after a doc comment mid-file.
- Multi-line comments against the one-line rule: `utils/fillViewport.ts:11-17` (block doc), `exam/examChecks.ts`, `layoutPresets.ts:1`, `pageCodes.ts:1`, `omrWorker.ts:1` and `utils/autosave.ts:1`. Long single-line JSDoc is accepted by the project; only `fillViewport` is genuinely multi-line prose.
- `utils/titleRowLayout.ts:158`: `textLines` yields `used = w % width`, which is 0 for an exact multiple, so the next word does not start a new line. Cosmetic.
- `utils/releaseNotes.ts:55`: a bare URL swallows trailing `.` and `,`. Hrefs are restricted to `http(s)`, so no `javascript:`. Safe (tokens, no HTML).
- `exam/examMapping.ts:15,38,60,83`: `any` in the mapper internals. `versionsField` stringifies a missing label as `"undefined"`, and `extraNotesField` turns a missing height into `NaN`. Both are malformed-input edge cases.
- `workers/qrWorker.ts:73`: "no QR code found" is a normal outcome reported as `ERROR`, which the pool rejects as an `Error`. This is control flow by exception. Callers must catch; check `scan/` callers.

### 17. dead code · low
`exam/loadExam.ts:51-60`: the `authenticated === false` branch (local-only load). Every session is a server-account session per CLAUDE.md; `ctx.authenticated` is `isAuthenticated`. If the store can be false before sign-in the route is unmounted anyway. Candidate for deletion.

## Reuse and duplicate checks (whole-repo greps)

Found hand-rolled copies, beyond the known list:

| Keeper | Copy |
|---|---|
| `utils/compare.ts compareCodeUnits` | `exam/examChecks.ts:113 byCodeUnits` (identical) |
| `exam/retention.ts defaultRetentionUntil` | `exam/examMapping.ts:119`, `repositories/examRepository.ts:185` (retentionDays param), `routes/exams/+page.svelte:279` (known class; two more sites) |
| `utils/format.ts formatDate` | `gradebook/GradeEntry.svelte:137` and `GradeItemLabel.svelte:15` (known gradebook toLocaleDateString); `routes/exam/new/+page.svelte:31` hard-codes `"de-DE"` and ignores the UI locale |
| `utils/storage.ts` | clean: no raw `localStorage` use outside `app.html` (the pre-hydration theme script, justified) |
| `utils/download.ts downloadBlob/downloadUrl` | clean: no other `.download =` anywhere |
| `utils/idle.ts whenIdle` | clean: no other `requestIdleCallback` |
| `utils/withinTime.ts` | clean: the only `Promise.race` |
| `utils/parseDecimal.ts` | clean: no other `replace(',', '.')` parsers |
| `utils/decodeText.ts` | clean: the other `TextDecoder` uses decode JSON or crypto, not CSV text |

Other checks:
- **Sleep:** `new Promise(r => setTimeout(r, ms))` is hand-rolled in `latex/compiler.ts:372`, `sharing/studentPage.ts:45` and `export/progress.ts:26`. There is no shared `sleep` util. Add one.
- **Random:** `exam/versionAssign.ts:9` has its own unbiased `randomBelow` (CSPRNG rejection sampling). It is the only one; `randomCode` uses `% 32`, which is unbiased because the alphabet has exactly 32 characters. Fine.
- **School year:** `utils/listSections.ts:19,25` and `gradebook/schemes.ts:169` both encode "August starts the school year". Two sites of the same rule; expose one `SCHOOL_YEAR_START_MONTH` constant.
- **Near-duplicates inside utils:**
  - `utils/serverBacked.ts` (7 lines) is a trivial alias of `get(isAuthenticated)`. Callers could call the store directly.
  - `utils/studentLookup.ts` is a thin wrapper of `submissionJoin`.
  - `utils/autosave.ts` and `utils/writeQueue.svelte.ts` each own a save-status machine. `writeQueue` imports the `AutosaveStatus` type, so the shape is shared, but the error-message extraction is duplicated (known class).
  - `utils/lazyMap.ts` and `utils/keyedOnce.ts` both guard per-key in-flight loads and are not merged. The semantics differ (store entries versus promise sharing), so keeping both is defensible.

## Worker message protocols

- **Trust:** all three workers accept messages from the main thread of the same origin only. No `postMessage` to or from foreign windows.
- **argon2Worker (sound):**
  - The password bytes and the salt are transferred; the worker zeroes `pass` in `finally`.
  - Errors are classed `unavailable` (fall back to the main thread) versus `error` (final).
  - The main side terminates the worker after one reply (`keyDerivation.hashInWorker`).
  - The hash buffer is transferred back.
  - No finding.
- **qrWorker:** every failure is reported as `{type:'ERROR'}`, and `err.message` is forwarded raw. There is no PII in it. The WASM override is self-hosted (matches CLAUDE.md).
- **omrWorker:**
  - Three request types are multiplexed on one `onmessage`: `OMR_PROCESS`, `REGISTER_PAGE` and `MEASURE_TILT`. The latter two swallow errors (return null) while the first returns `ERROR`. Replies carry no correlation id except `REGISTER_PAGE`.
  - Replies are matched by order in `WorkerPool` (documented) and in `grading/mcRerun.ts:spawnOmrRunner`. There, `send()` registers one `message` listener per call, so two overlapping `run`/`measureTilt` calls on the same runner cross their replies. The "one at a time" contract lives only in a comment. Out of slice, worth a look.
- **pool:** see findings 7, 8, 9. A crashed worker is replaced, and its task rejected with `err.message`, so a failed-to-load worker script is retried forever (no retry cap).

## exam data mapping (round trip)

Fields of `ExamRecord` through `mapApiToExamRecord` then `mapExamRecordToApi`.

**Lost or changed:**
- `resultsPurgedAt` is not read from camelCase (finding 4).
- `stepChecks`, `isFavorite`, `archivedAt`, `isShared`, `sharedAt`, `shareAskedAt`, `copiedFromExamId` and `pseudonymVersion` are not written by the API mapper. This is by design, but only the first three matter for the archive import (finding 5).
- `versions` are written only by `versionsToApi`. The two callers (`serverImport`, `versionContent`) do. `examRepository.save`/`create` do not send versions, so `save()` of a bound exam leaves versions alone. OK.
- Empty-string collapse: `infoText: raw.info_text || raw.infoText`, and the same for `gradingKey`, `latexPreamble`, `latexTemplate`, `course`. The `""` value turns into `undefined`, which the API reads as "leave alone". So "clear the info text" can only be saved while the in-memory record still holds `""`. A re-mapped record loses the distinction. This is consistent with how `topic` is handled (`?? undefined`). Low, but it is a trap for the Layout templates ("apply empty info text").
- `datumFields` re-derives legacy minutes on every write. A cleared `durationMinutes: null` with a `datum` containing "(30 Min)" gets silently re-split. That only happens for pre-#265 data.

**Clean:** the versions round trip (id, kind, label, orderIndex, datum, pageBreaks) is symmetric. The print fields go through `printSettingsOf` (normalising, not lossy, except that `stickerSpots` is coerced by layout and by `noStickers`, which can rewrite a stored value on the next save: intentional).

## Clean

- `autosave.ts`: the failed-save retry logic, the `again` flag and the timer handling are consistent (checked the `runOnce` / `flush` / `dispose` paths). `dispose()` flushes only when a timer is pending (a running save is left to finish). OK.
- `examChecksService.ts`: the per-exam queue, `lastSaved` bridging and drain cleanup are correct, and a failed save does not block the next one.
- `submissionJoin.ts`: join keys are computed in parallel and the maps are consistent. The `!` assertions are safe by construction.
- `versions.ts`, `versionContent.ts`, `versionAssign.ts`, `versionPrint.ts`: the junction payload builder never emits group members standalone. `randomBelow` is unbiased. `unbindVersion` drops the bound fields. No defect found.
- `pageCodes.ts`: the QR text format and the parser regex agree (`EXM1:<tag>[-<ver>]:<page>[:id]`). `codeMatchesExam` handles the 6-char tag.
- `printLayout.ts` and `layoutPresets.ts`: normalisation and clamping are consistent (booklet offset ±10 in 0.5 steps, extra pages 0 to 20, enum validation on stored templates).
- `modules.ts`: defaults to on when capabilities are unknown, the dependency closure is correct, and the route guard patterns match the link builders (`exercisePassHref` uses `exercise=`). Module gating through `moduleOn` is used in `homeData.shownTasks` (`TASK_MODULES` plus per-task `modules`).
- `storagePolicy` usage: `examCounts.loadResultCounts` and `homeData.overviewRecords` use `resultsAreLocal()`, not raw mode strings. No hard-coded mode lists in the slice.
- `exam/examPreview.ts` and `layoutSample.ts`: compile through `compileWithCache` with `effectiveLatexCompilation()` (no raw preference). Results-only (withheld-code) exams are blocked before compiling.
- `listSections.ts` and `listSort.ts`: school-year logic and the stable sorts. `schoolYearOfIso` reads the date as written (no timezone shift); `parseExamDatum` constructs local dates and validates month and day rollover.
- `studentQr.ts`: the sticker payload parse and format are symmetric (`_` in the id is stripped), and LMS ids are only taken from stored fields, never guessed from the sticker (matches #284).
- `releaseNotes.ts`: token-only rendering, linear scan. No HTML injection path.
- `connectorSnippets.ts`: POSIX quoting is correct; the token is always single-quoted.
- `scrollLock.ts`, `fullscreen.ts`, `longPress.ts`, `resizeDrag.ts`, `fitLabel.ts`, `fillViewport.ts`: listeners and observers are cleaned up in `destroy`. `fillViewport.update` resets `min` to the default when omitted (documented behaviour).
- No legacy Svelte syntax found (`Selection`, `copyState` and `writeQueue` use runes; `dirtyClose` too). No file in the slice exceeds 600 lines (largest: `omrWorker.ts` at 449).
- `legal/operator.ts` and `legal/retentionPeriods.ts`: operator data only from `VITE_LEGAL_*`; the retention fetch is credential-less and fails closed to `null`.
