# F03 exam UI review (frontend/src/lib/components/exam/ + frontend/src/routes/exam/)

## Coverage

All non-test files in the slice were read top to bottom (about 9.8k lines). Exceptions: `sketch/SketchPage.svelte` lines 200-628 were only skimmed (pure SVG drawing: each loops, `{@html}` grep, no state/effects), and `ExamMergePreview.svelte` / `ExamLayoutSettings.svelte` were read in chunks, in full.

Routes (`frontend/src/routes/exam/`):
- `new/+page.svelte` 125
- `[id]/+layout.svelte` 117
- `[id]/+page.svelte` 323
- `[id]/content/+page.svelte` 485
- `[id]/export/+page.svelte` 305
- `[id]/grade/+layout.svelte` 91
- `[id]/grade/+page.svelte` 45
- `[id]/grade/mc/+page.svelte` 352
- `[id]/grade/exercises/+page.svelte` 9
- `[id]/grade/full/+page.svelte` 9
- `[id]/layout/+page.svelte` 76
- `[id]/manual/+page.svelte` 34
- `[id]/print/+page.svelte` 425
- `[id]/results/+page.svelte` 240
- `[id]/review/+layout.svelte` 31
- `[id]/review/+page.svelte` 207
- `[id]/review/objections/+page.svelte` 19
- `[id]/scan/+page.svelte` 569
- `[id]/students/+page.svelte` 171
- 13 redirect-only `+page.ts` files (check, check/ai, check/mc, results/archive|reviews|share, stats, verify, verify-item)

Components (`frontend/src/lib/components/exam/`), all 38 `.svelte` files:
- ExamDetailsForm 164, ExamExercisePicker 264, ExamExportModal 72, ExamFieldTable 92
- ExamLayoutSettings 414, ExamLibraryModal 197, ExamMergeParts 57, ExamMergePreview 153
- ExamMetadataEditor 348, ExamPageHeader 39, ExamPreviewPanel 473, ExamProposals 115
- ExamResyncFlow 203, ExamShareFlow 156, ExamStepLinks 111, ExamStructureOutline 98
- ExamSummary 145, ExamSummaryModal 79, ExamTimerDialog 90, ExerciseLabel 45
- ExerciseList 243, ExtraNotesField 78, LayoutChoiceRow 100, LayoutTemplateRow 179
- McGroupStagingPanel 110, MergeReviewLayout 30, OmrPinList 77, OverridableText 132
- PageBreakDivider 36, PrintPlan 656, PrintSingleStudents 81, PrintVersionsTable 103
- ReviewExamProposalModal 212, VersionStructureNotice 35, VersionTabs 51
- sketch/PageInfo 57, sketch/SheetSketch 245, sketch/SketchPage 353

Cross-checked outside the slice: `utils/autosave.ts`, `exam/loadExam.ts`, `exam/saveExamLayout.ts`, `grading/omrTemplatePrep.ts:49` (`loadExamCompileContext`), `modules/modules.ts`, `crypto/pseudonymKey.ts`, `stores/session.ts` (`isAuthenticated`), `backend/app/routers/exams.py` (update semantics) and `backend/app/schemas/exam.py`.

## Findings

### 1. HIGH · correctness (lost update) · CONFIRMED (traced), reordering PLAUSIBLE at runtime
`routes/exam/[id]/content/+page.svelte:274-309` (`saveExerciseLinks` / `writeExerciseLinks`), plus `ExamExercisePicker.svelte:219`.

**Defect:** Every edit (move up/down, remove, page break, version add/remove, retake date, picker apply) immediately calls `writeExerciseLinks()` with no serialisation.
- `linksSave` is `createAutosave({run: async () => {}})`. Only `track()` is used, which just counts in-flight promises. It does not queue.
- `api.patch` has no queue (`api/client.ts` only dedupes GETs). Each call snapshots the whole link set at call time, and `PATCH /exams` is a wholesale replace.
- Two quick clicks on "move down" send two concurrent full PATCHes. If they arrive out of order, the server keeps the older order while the UI and Dexie hold the newer one.
- `loadExamData()` treats the server as authoritative and mirrors it over Dexie. The next load, preview-compile refresh or version switch then silently reverts the teacher's edit.

**Related:** if the PATCH fails, local Dexie has already been rewritten (the tx runs before the PATCH). The error is shown only in the tab's transient save status. The next server load overwrites the local copy, so the edit is lost and the teacher only saw a brief "save failed".

**Fix:** Serialise like `saveExamChecks` (a promise-chain queue, used in `exam/examChecksService`). Chain `writeExerciseLinks` through one queue, or coalesce with `createAutosave.schedule/flush`, which already guarantees one save at a time plus a re-run. On failure keep the dirty flag and retry, or at least show a persistent error. Do the Dexie write after the PATCH succeeds, or keep it in the same queued unit.

### 2. MEDIUM · correctness (stale state across `[id]` change) · CONFIRMED for the trigger, PLAUSIBLE for impact
Pages whose component is reused when only `params.id` changes do not clear the previous exam's data, or ignore the change entirely.

Real trigger: `[id]/+page.svelte:178` (`duplicateExam`) does `goto('/exam/<copy>')` from Overview to Overview of another id. SvelteKit reuses the component. History back/forward between two same-step URLs does the same.

Per page:
- `[id]/+page.svelte:70-93` (`load`): never clears `exam`, `exercises`, `submissions`, `notice`, `sync`, so the old exam stays visible and editable until the new one arrives. CLAUDE.md requires clearing at once.
  - `ExamDetailsForm.svelte:106` reads the `exam` prop after `await` (`{...exam, ...values}`).
  - If the prop switched to exam B while A's save was in flight, the sealed local record of B is overwritten with A's field values (title etc.) and `onSaved` puts that on screen. Server B is untouched.
  - The id-change `reset()` (`ExamDetailsForm.svelte:119-125`) also silently discards a pending edit of A (the timer then finds `edit === saved`).
  - Fix: capture `exam` (and `exam.id`) at the start of `save()`, and clear page state in `load()`.
- `[id]/scan/+page.svelte:75`: `const examId = page.params.id || ""` is non-reactive. After an in-place param change, uploads, deletes and the OMR context all target the previous exam, which is a misfiling risk for student scans. Use `$derived` and re-run `onMount` work in an id-keyed effect, or wrap in `{#key examId}`.
- `[id]/students/+page.svelte:95-104`: `load()` only runs in `onMount`, with no stale guard. After a param change it shows the old exam's roster, and `onRosterChanged={load}` then mixes ids.
- `[id]/export/+page.svelte:89-106`: `load` has no guard and does not clear `gradedUrl`, `sheetUrl`, `gradedPages`, `loadError`. The previous exam's combined graded PDF (student data) stays downloadable under the new exam's file name.
- `[id]/review/+page.svelte:54-66`: `reload()` keeps `form.selected` (`if (!form.selected.size)`), `includeSolution` and `error` from the previous exam. Stale student keys remain selected, so a send could target a wrong key set.
- `[id]/grade/mc/+page.svelte:196-199`: `pinState` is not cleared on id change. Low.

Keepers: `utils/loadGuard.ts` (`createLoadGuard`), used correctly in the Print, Layout, Results and `+layout` pages. `grade/exercises/+page.svelte` and `grade/full/+page.svelte` use `{#key examId}`, which is the simplest fix for the others.

### 3. MEDIUM · correctness (unsaved state on navigation) · CONFIRMED
- `ExamDetailsForm.svelte:21`, `ExamLayoutSettings.svelte:33` and `layout/+page.svelte:24` expose and bind `dirty` "for the page's leave guard", but nothing reads it.
  - The Overview page binds only `status`. The Layout page declares `let dirty` and never reads it.
  - There is no `beforeNavigate` or `beforeunload` for these pages (grep across `src`: only `GradingSession`, `hygiene` and `sendForm`).
  - Edits survive in-app navigation only because `onDestroy → autosave.dispose()` fires the save. A tab close, reload or crash within the 800 ms debounce loses them.
  - Fix: add one shared `beforeunload` plus `beforeNavigate` guard keyed on `autosave.busy`, or drop the dead `dirty` plumbing.
- `scan/+page.svelte:212-215`: leaving the page terminates the QR/OMR worker pools while `ingestScans` may still run. There is no `beforeNavigate` guard on `isProcessing`.
  - The comment at `:381` documents that a student is saved before its submission, so an aborted ingest leaves partial or orphan rows.
  - `refreshUnmatched` later "cleans" such rows.
  - Fix: guard the navigation while `isProcessing`, or abort ingest on destroy.

### 4. MEDIUM · project rule (pseudonym join) · CONFIRMED
`students/+page.svelte:47`: `hasSubmission = sub.pseudonymHmac === st.pseudonymHmac` compares raw stored values. CLAUDE.md says to use `joinKey(row)`, and `scan/+page.svelte:229-239` does so. Rows stored at different pseudonym versions (v1 raw, v2 keyed) never match, so the Students page and `StudentEditDialog`/`RosterManager` treat a student with a result as having none. That weakens the edit/duplicate warnings and the "scanned" labels. The same raw comparison is in `components/manual-grading/RosterManager.svelte:91` (outside the slice). Fix: one async `hasSubmission` set built via `joinKeys`.

### 5. MEDIUM · correctness (data-loss path) · PLAUSIBLE
`ExamExercisePicker.svelte:208-221` (`applyLibrarySelection`): the standalone selection is rebuilt as `selectedLibraryIds.map(id => libraryExercises.find(...)).filter(Boolean)`, and the result replaces `exercises`.
- An exam exercise whose id is not in the `/exercises` library list (the list comes from `api.get('/exercises')`, `:119`) is pre-selected in `open()` but dropped by the filter. It is silently unlinked on Apply.
- Candidates: a trashed or hidden library row, or a withheld-code import (`codeWithheld`).
- Fix: keep the existing linked record when `find` fails (`exercises.find(...) ?? libraryExercises.find(...)`).

### 6. LOW-MEDIUM · correctness · CONFIRMED
`ExamDetailsForm.svelte:85-103`: no client validation of `retentionUntil`.
- Clearing the date input sends `retention_until: ""`, but `ExamUpdate.retention_until` is `date | None`. This is a 422 on every autosave retry, and `silentError` hides it behind the status line.
- Out-of-window dates come back as raw server text.
- Do not send an empty value or an out-of-window date; show a field error.

The saved record is also built locally (`{...exam, ...values}`, `:106`) rather than from the server response, so server normalisation is not reflected.

### 7. LOW-MEDIUM · quality (stale read-modify-write) · CONFIRMED
`exam/saveExamLayout.ts:49-50`, called from `ExamLayoutSettings.svelte:138`: the sealed local copy is written as `{...exam, ...patch}` from the prop snapshot. Another writer (Content page versions, Print booklet offset, another tab) can have changed `exam` meanwhile, and the whole sealed record is overwritten with stale fields. Only the cache is affected (the server is patch-based), but it feeds `contentStamp` and offline fallback. Prefer to re-read, or store the PATCH response.

Also `api.patch(...)` there has no `silentError`, so an autosave failure opens the global HTTP error modal on top of the status line. This is inconsistent with ExamDetailsForm and the Content page, and against the frontend/CLAUDE.md gotcha.

### 8. LOW · reuse · PLAUSIBLE
`[id]/+page.svelte:150-169` (`deleteAllSubmissions`) loops `submissionRepository.delete` + `studentRepository.delete` itself. The Scan page deletes through `scan/scanActions.deleteScans`, which knows about `fromList` students (kept) and orphans.
- Two implementations of the same job, with different student-keeping behaviour.
- A mid-loop failure also leaves `submissions` stale (the reload sits after the loop and is skipped by the `catch`).
- Keeper: `deleteScans` or a single repository cascade.

### 9. LOW · dead code from the removed all-local mode · CONFIRMED
`isAuthenticated = email !== null` is always true for a server-account session, so these `else` branches cannot run:
- `ExamDetailsForm.svelte:83`
- `saveExamLayout.ts:43`
- `exam/loadExam.ts` (`loadExamData` else branch, lines 51-60)
- `ExamExercisePicker.svelte:118-123` (the `loadExercisesEncrypted` branch)
- `omrTemplatePrep.ts:73-77`
- `content/+page.svelte` (`$isAuthenticated` argument, `:93`)
- `new/+page.svelte:63` (`"local-teacher"` fallback)

Delete them, per "delete as you go".

### 10. LOW · project rule (dialogs) · CONFIRMED
Native `confirm`/`alert`/`prompt` are used instead of `Modal`/`ConfirmDialog`:
- `scan/+page.svelte:295, 301, 310, 316, 353, 363, 375, 480, 484-503`
- `grade/mc/+page.svelte:146`

The Scan page's `prompt()` also takes the split page number without an upper bound (`parseInt` only checks `> 1`).

### 11. LOW · error handling · CONFIRMED
- `content/+page.svelte:98-100`: a failed `loadExam` only `console.error`s. `loaded` stays false and `errorMsg` stays empty, so the page shows an endless preview spinner and no message.
- `content/+page.svelte:104-111` (`refreshSources`, run by the preview Compile button) replaces `exercises`, `mcGroups` and `versionContents` from the server snapshot via `adoptVersions`. This drops local edits whose save failed or is still in flight (ties to finding 1).
- `grade/mc/+page.svelte:114-118`: with no session key, the re-run reports "complete" for 0 submissions instead of an error. No navigation guard while it runs (rows are idempotent, so low).
- `results/+page.svelte:181-189`: `confirmAndExport` is an `async` handler without try/catch. `assertNoUnconfirmedAgentScores` can throw, giving an unhandled rejection. I did not verify whether `StatsPage` catches it.
- `students/+page.svelte:58` and `scan/+page.svelte:144`: the exam read is `.catch(() => undefined/null)` with no user signal.
- `scan/+page.svelte:218-290` (`loadScannedSubmissions`): no stale guard, and it is called from many places concurrently. An older read can finish last and overwrite a newer list. A sequence counter fixes it.

12. **low** — Security/privacy finding, tracked in a private security advisory (A10).

### 13. LOW · quality / large files
- `PrintPlan.svelte` is 656 lines (over the ~600 rule). The made-file state (`jobPdf`, `keep`, `fileKey`, `made`, `prepare`, `imposeSheet`, `combineVersions`, ObjectURL lifecycle) is a self-contained unit.
  - Suggest `lib/exam/printFiles.svelte.ts` plus a `PrintJobRow` snippet or component. That would leave about 350 lines.
- `scan/+page.svelte` at 569 mixes OMR context, ingest, and a list loader with dialogs. Suggested split: `useScanList.svelte.ts` (`loadScannedSubmissions` plus mapping) and `ScanActions` (delete, split, export).
- `content/+page.svelte` at 485 is fine, but the versions logic (`addVersion`, `removeActiveVersion`, `switchVersion`, `stashActive`) and the link-save queue (finding 1) would move to `lib/exam/examLinksEditor.svelte.ts`.
- Unused `params` props: `scan/+page.svelte:73`, `manual/+page.svelte:14`.
- Hard-coded `aria-label="A"` in `ExamStepLinks.svelte:242`.
- `goto(url, {shallow: true, replace: true})` in `content:146` and `print:272` uses options that are not in the documented SvelteKit `goto` options (`replaceState`, `noScroll`, `keepFocus`, `state`). The same pair is used in `courses/[id]/participation`. `node_modules` is absent, so I could not check whether the project's SvelteKit 3 defines them. Verify; otherwise the version tab changes push history entries.
- `ExerciseList.svelte:74-84` computes points with `parseExerciseScore(...) || maxPoints` for MC groups, while the Overview (`+page.svelte:107`) sums `maxPoints`. This is the known points-computation duplication, but the two numbers can differ on one exam (Overview shows a different total than the Exam tab).
- `ExamPreviewPanel` creates blob URLs manually in places. This is the known `pdfBytesToUrl` pattern, which it does use; `PrintPlan:239, 285` bypass it.

## Clean

Checked and found clean:

- **Results routed through repositories (`resultsAreLocal`).** No direct Dexie writes of results anywhere in the slice.
  - Reads and writes go via `submissionRepository`, `studentRepository`, `scoreRepository`, `statisticsRepository`.
  - The only `db.*` use is `content/+page.svelte:288`, for `examExercises`/`examMcGroups`, which are exam structure rather than results.
  - `review/+page.svelte` shows the hybrid note via `resultsAreLocal()`.
  - Results page statistics read through the repositories; the kept anonymised record is sealed by `statisticsRepository`.
- **`$moduleOn` / `moduleEnabled` gating.**
  - Gated: exam timer, courses, scans, objections, omr, onscreen_grading; the export page's graded-PDF box (`$moduleOn("scans")`); Review and Grade tabs; the Layout aid section; templates.
  - Route-level gating exists via `EXAM_STEP_MODULES`.
  - The non-reactive `moduleEnabled` calls are in event handlers, which is fine.
  - `new/+page.svelte` uses `moduleEnabled("scans")` at create time.
- **Svelte 5 runes.** No legacy syntax (`export let`, `on:`, `<slot>`, `$:`). Raw state is used for records. Effects read their triggers first and run bodies in `untrack`. TDZ ordering is respected (effects at the end).
- **Race guards that are correct:**
  - `[id]/+layout.svelte` (`createLoadGuard`, `watchExamChanges`, stop on cleanup)
  - Print `load` (clears state first, guard)
  - Layout page `load` plus `withSavedExam` id check
  - Results page `loadStats`
  - `ExamResyncFlow` (`seq`)
  - `ExamMergePreview` (`seq`, `previewQueue.cancel`, URL revoke on destroy)
  - `ExamPreviewPanel` (URL revoke, `layoutVersion` stale mark)
- **Injection.** No `{@html}` / `innerHTML` anywhere in the slice. Info text and sample lines render as escaped SVG/text. External/proposal text (`d.message`, titles) is rendered as plain text.
- **Redirects.** All `+page.ts` redirects `encodeURIComponent` the id and only redirect inside `/exam/<id>/…`, so there is no open redirect.
- **Dialogs and gotchas:** `ExamShareFlow`, `ExamResyncFlow` and `OmrPinList` use `ConfirmDialog`, with `busy` and `error` wired and the force-confirm flow handled. `silentError` is used in the Content page's link PATCH and ExamDetailsForm.
- **Trash and exam cascade:** deletes go through `examRepository.delete` and `newTrashGroup`; Overview shows the trash hint.
- **Autosave primitives:** `createAutosave` use in `ExamDetailsForm` and `ExamLayoutSettings` is correct (re-run for edits made during a save, retry timer on failure). The weaknesses are only findings 3, 6 and 7.
- **i18n:** user-visible strings go through `$t`/`translate`, apart from the `confirm` text sources, which are translated.
