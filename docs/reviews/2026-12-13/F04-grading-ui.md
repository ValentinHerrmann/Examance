# F04 grading-UI deep review

Slice: frontend/src/lib/components/{grading,verify,manual-grading,scanning}. Read read-only; no tests run.

## Coverage
All 66 non-test files, every line read (10,067 lines total), under frontend/src/lib/components/:
- grading/ (36 files): GradingSession.svelte 615, GradingWorkspace.svelte 381, ScanCanvasViewer.svelte 620, ScanCanvasViewer.ts 356, strokeInput.ts 503, pointerInput.ts 154, palmGuard.ts 159, scanZoom.ts 127, exerciseFocus.ts 245, scanPageRenderer.ts 102, annotationUndo.ts 107, hoverGhost.ts 59, ScanPage.svelte 59, toolbarLayout.ts 79, ScoreCard 125, ScoreRow 134, ScoreEntry 124, GradeSummaryCard 88, ExerciseStepper 113, ExercisePassBar 49, ExercisePass 156, GradingHeader 175, GradingStart 103, TextMarkInput 105, ClosingRemarkField 59, AnnotationToolbar 97, StampDrawer 62, StampGlyph 26, SolutionPanel 97, ZoomPageControls 47, GradingViewSwitches 11, AgentBadge 28, PassAgentNote 29, PassNextButton 29, ExerciseSwitchDialog 69, ReviewDialog 113, ReviewThread 49, ReviewReplyBar 66
- verify/ (9 files): McItemVerificationCard 691, McItemVerificationView 214, McVerificationOverview 249, McVerificationQueue 105, McSureCheck 138, McDetectionSettingsPanel 146, McRerunDialog 76, OmrParamsDiff 62, ReviewProgress 75, SubmissionVersionSelect 60
- manual-grading/ (5): ScoreGrid 443, PasteImportModal 391, RosterManager 293, ManualGradingContainer 218, ScoreInputCell 47
- scanning/ (17): ScannedSubmissionsTable 207, StraightenPagesDialog 254, MergeScansDialog 180, RearrangePagesDialog 142, ScanPreviewDialog 121, ScanPreviewModal 87, UploadNotes 80, ScanDropZone 57, UnmatchedScans 28, UploadStatus 32, UploadButton 35, SortHeaderCell 47, GradedPdfDialog 24, HardwareProfileCard 22, ScanPageTile 23
Also read for caller/callee verification (outside slice): utils/autosave.ts, grading/gradingStore.ts, grading/scoreService.ts, grading/scoreEdits.ts, grading/scoreInput.ts, utils/parseDecimal.ts, utils/resizeDrag.ts, grading/scanPrefetch.ts, routes/exam/[id]/grade/+page.svelte.

## Findings

### 1. HIGH · correctness/data-integrity · CONFIRMED — verify/McItemVerificationCard.svelte:327-373 (window keydown)
`handleKeydown` ignores modifier keys and `e.repeat`. Only inputs/textarea/contenteditable are skipped (no `select`, no open-dialog check).
- Ctrl/Cmd+C (copy) hits the `c` branch: it calls `preventDefault()` and `handleConfirmAsCorrect()`, so a detection is confirmed and the view advances. Ctrl+R (reload) restores the original detection, and Ctrl+O is hijacked. Ctrl/Cmd+1..9 (browser tab switch) toggles answer options and is preventDefault-ed.
- Holding `c` auto-repeats: after each save it advances, and the next item is confirmed again without being looked at. The docs say held keys never confirm in the MC check (grading_by_exercise.md); this card has no `e.repeat` guard (grep for `repeat` in verify/ finds nothing).
- While the "skip unreviewed?" ConfirmDialog (`pendingAdvance`) or the exercise editor modal is open, `c`, `1-9` and `→` still act behind it. `c` silently accepts the item the dialog is asking about.
Failure: a teacher copying text, or leaning on a key, accepts OMR readings unseen; the calibration stats then count them as reviewed and trained-on.
Fix: bail on `e.ctrlKey||e.metaKey||e.altKey`, `e.repeat`, `document.querySelector("[aria-modal='true']")` and `select`. `GradingWorkspace.navKey` already does the first three; extract one shared `isPlainShortcut(e)` helper.

### 2. MEDIUM · correctness (stroke persistence) · CONFIRMED — grading/strokeInput.ts:100-123 + grading/ScanCanvasViewer.svelte:318-333
Drawing and stamping are allowed while a scan is loading, when `strokesSubmissionId === null`. During `loadSubmissionCanvas` the "Loading..." placeholder page is a real canvas stack and `StrokeInput.down` has no guard. `gradingStore.currentStrokes` still holds the previous student's strokes.
- A stamp or erase in that window calls `persistStrokes` (appended to the previous student's array) and `recalcScores()`. That runs `recalculateAutoScores(exercises, previousStudentStrokes, newStudentScoreInputs, ...)` and writes auto scores derived from the previous student's marks into the new student's `scoreInputs`.
- If the scores finished loading first (`loadedFor === sub.id`), the autosave then persists those wrong scores for the new student. `saveOnce` only protects the annotation layer via `ownsStrokes`.
- Otherwise `applyAnnotations` later replaces the strokes and the teacher's mark vanishes silently (stroke loss, no message).
Contrast: `confirmAgentSuggestion` and `applyLayer` already refuse while `strokesSubmissionId === null`.
Fix: `StrokeInput.down`/`placeText`/undo-redo should return early (or the overlay get `pointer-events-none`) while `strokesSubmissionId === null`; expose a `canEdit()` in `StrokeInputView`.

### 3. MEDIUM · correctness (save failure) · CONFIRMED — grading/GradingSession.svelte:447-459,462-468
`saveOnce` mutates the in-list `sub` (annotationCt/Iv/hasAnnotations) before `saveSubmissionScores`. If that call throws (transient network/5xx, which the autosave retries):
- (a) Erased-all-marks case: `sub.annotationCt`/`hasAnnotations` were already cleared and `clearAnnotations` was local. The retry sees `ownsStrokes && (sub.annotationCt || sub.hasAnnotations)` as false, so `clearAnnotations` is never sent again. Scores save, the server keeps the old annotation layer, and the deleted marks reappear on reload.
- (b) Marks case: `sub.annotationIv` is already the new, never-stored IV, so the retry sends `ifAnnotationIv` = that unsent IV, gets a spurious 412 (`AnnotationsChangedError`), and goes through `adoptServerLayer`/`replaceStrokes` (undo history reset, canvas redraw) for nothing.
Fix: seal into locals and assign them to `sub` only after `saveSubmissionScores` resolves (or restore the previous values in a catch); derive `clearAnnotations` from the store, not from `sub`.

### 4. MEDIUM · correctness (lost edit) · CONFIRMED — grading/GradingSession.svelte:297-347
In `initExerciseScores`, `setScoreInputs/PartInputs/McState/ManualOverride(sheet...)` at 341-344 overwrite anything the teacher typed into the score fields while the scores (or strokes) were loading. `isDirty` stays true, so the next autosave stores the loaded values. The comment "Edits made while the scores loaded ... save them now" is true only for strokes. The typed score is silently discarded while the status shows "Saved".
Fix: disable the score fields until `loadedFor === currentSub.id` (expose a `scoresReady` prop), or merge edits made since `markClean`.

### 5. MEDIUM · correctness (lost edit on exit) · PLAUSIBLE — grading/GradingSession.svelte:279-286 + utils/autosave.ts:66-73
`onDestroy` calls `autosave.flush()`, then sets `disposed = true`. If a save is already running, `flush()` only sets `again = true`, and the re-run goes through `saveCurrent`, which now returns early on `disposed`. Edits made during the last in-flight save (a mark drawn in the last seconds before leaving) are lost. Related: `beforeNavigate` for `type === "leave"` cancels the unload and flushes, but the page may still close.
Fix: for the destroy path pass a final snapshot to the save, or let the re-run proceed using the snapshot captured at destroy.

### 6. MEDIUM · correctness (silent save failure) · CONFIRMED — verify/McItemVerificationCard.svelte:187-283
`handleToggleOption`, `handleRestoreOriginal` and `handleApplyKeyScore` apply the correction to the local writable-derived state first, then `await onSave(...)` inside try/catch that only `console.error`s. A failed save leaves the card showing the corrected answer and score as if stored (it only resets when `scoreRecord` changes), and the teacher moves on. `handleConfirmAsCorrect` also swallows the error but at least does not advance.
Also: the row `onclick` (line 576) is not guarded by `isSaving` (only the checkbox is disabled), so rapid clicks fire concurrent `scoreRepository.saveOne` calls that can complete out of order.
Fix: surface `error` in the card (Alert), roll back the local override on failure, guard the row click with `isSaving`.

### 7. MEDIUM · rule violation ("MC answers change only in MC check") · CONFIRMED — grading/ReviewDialog.svelte:53-65; manual-grading/ScoreGrid.svelte:148-152; manual-grading/PasteImportModal.svelte:262-268
`ScoreEntry` locks OMR-owned MC scores via `mcCheckOwnsScore` (readonlyReason, `resettable=false`). The objection dialog's `ScoreRow` passes neither, so `setTotal`/`resetExercise` can overwrite or clear an MC score there. Likewise the manual grids and paste import write a typed number over an MC row; `planRow` keeps `selectedOptions`/`omrMeta`, so score and selected options disagree and the MC check stats show a "confirmed" reading with another score.
Fix: reuse the `locked` computation from ScoreEntry in ReviewDialog; exclude MC-locked exercises in `saveStudent`/`saveCell`/`importRows` (or write only when the row has no `omrMeta`).

### 8. MEDIUM · race · PLAUSIBLE — manual-grading/ScoreGrid.svelte:144-158, ScoreInputCell.svelte:270-272
Student-first grid: every commit writes all exercises of the student from a snapshot of `rawInputs`, and blur and change both fire a save. Saves are not serialised (`createAutosave({run: async()=>{}})` is only a status line). Edit A, tab to B, edit B: if the slow A save lands after the B save, B reverts to its old stored value. Server mode reorders under latency.
Fix: serialise `save()` per student (promise chain) or write only the changed cell.

### 9. LOW-MEDIUM · robustness · CONFIRMED — grading/GradingSession.svelte:167-168 and 153-202
`Promise.all([loadExamEncrypted, loadExamExercisesEncrypted])` sits outside the try/catch. If it rejects, `onMount` rejects with no UI error, and with `submissions.length === 0` the page shows the "no submissions for this exam" EmptyState: a misleading empty state that CLAUDE.md prohibits for failed reads. Also, `onMount` continues (setCurrentIndex, initExerciseScores) after the component was destroyed, because there is no `disposed` check after the awaits; this can leak `strokesSubmissionId`/scores into the store of the next grade page.
Fix: put the exam reads inside the try and set `submissionsLoadError`; check `disposed` after each await.

### 10. LOW-MEDIUM · memory/perf · PLAUSIBLE — grading/ScanCanvasViewer.svelte:263-278,474-549, ScanPage.svelte:296-300
- `setPages` mounts scan + focus + overlay canvases at full 2x size for every page up front (only scan rendering is lazy). 10 pages is roughly 3 x 8 MB x 10, close to the iPad per-tab canvas cap the repo documents.
- The effect at 541-549 runs `redrawAllOverlays()` on every `scoreInputs`/`mcState` change. Each stamp (via `recalcScores`) therefore clears and redraws every page's full-size overlay, visible or not.
Fix: redraw only the visible or affected page. Allocate focus/overlay canvases lazily, as the scan canvases are rendered.

### 11. LOW-MEDIUM · perf/dup · CONFIRMED — grading/GradingSession.svelte:363-376 vs ScanCanvasViewer.svelte:342-352
For each student the same annotation layer is fetched and decrypted twice, once by `loadStrokesFor` (`getById scan:false`) and once by the viewer, which races it (`needsLayer` is evaluated before the session's fetch resolves). If an AI agent writes between the two reads, `onSubmissionHydrated(layer)` replaces the list row (new `annotationIv`) while `baseStrokes`/scores derive from the older layer, so the next save's compare-and-set and merge base disagree.
Fix: one owner for the layer (the session passes decrypted strokes and the row to the viewer), or have the viewer only decrypt what the session already hydrated.

### 12. LOW · i18n · CONFIRMED — grading/GradingSession.svelte:443
`throw new Error("Cannot save grading without a session key ...")` is a hard-coded English string shown in the save status. Use `translate(...)` (the sibling errors do). Also: grading/GradingHeader.svelte:103 `"Kurzarbeit"` fallback; manual-grading/RosterManager.svelte:173 `<code>Name [Tab or Comma] StudentNumber</code>`.

### 13. LOW · robustness · CONFIRMED — manual-grading/RosterManager.svelte:52-81
`handleAddSingle` and `handleAddBulk` have no try/catch and no busy guard: a failure is an unhandled rejection with no message. A partial bulk failure leaves earlier students created and `bulkText` kept, so a retry duplicates them. A double click or Enter twice creates duplicates.
Fix: busy flag, try/catch into an inline error, clear the lines already created.

### 14. LOW · correctness · PLAUSIBLE — manual-grading/PasteImportModal.svelte:112-122,128-140
- Header auto-detect uses `includes("name"|"student")` and `includes("nr"|"id"|"matrikel")` with last-match-wins. "Nachname, Vorname" selects Vorname as the name column; "Candidate"/"Valid" match `id`. Rows then match the wrong or no students.
- `\n` split with tab cells breaks on quoted multi-line Excel cells.
- Two pasted rows for one student: last wins silently.
- Name matching picks the first of duplicate names without a warning.
Suggest showing the detected columns in the preview as a selectable mapping.

### 15. LOW · correctness · CONFIRMED — grading/ScoreRow.svelte:167-171
Clamp uses `parseFloat` against `max`; the repo's keeper `parseDecimal`/`scoreToWrite` (issue #299, "every points field accepts the same input") is not used here. If `ex.maxPoints` were undefined, `Math.min(max, x)` gives NaN, which `setScoreInput` stores (counted as graded, sum NaN). Values are not snapped to the 0.25 step (1.005 is stored). While typing "1." in Chrome, `value` can be "" and the field resets.
Fix: route through `scoreToWrite`/`parseDecimal`, guard `Number.isFinite(max)`, optionally round to 0.25.

### 16. LOW · correctness · PLAUSIBLE — grading/GradingWorkspace.svelte:244-259
Undo/redo (Ctrl+Z/Y) stays active behind open modals (only `navKey` checks `aria-modal`); e.g. Ctrl+Z in the ConfirmDialog undoes strokes. Fix: same modal check for the undo branch.

### 17. LOW · robustness · PLAUSIBLE — grading/ScanCanvasViewer.svelte:318-422, onDestroy
`loadSeq` is not bumped on destroy, so an in-flight `loadSubmissionCanvas` that completes after unmount calls `applyAnnotations` (`setStrokesSubmissionId`, `setCurrentStrokes`) on the freshly reset store (see 9). After a failed scan/decrypt load there is no retry control (only navigating away/back). `openScanPdf` does not destroy `doc` if `getPage` throws (leak). `scanPageRenderer` never calls `pdfPage.cleanup()`.

### 18. LOW · perf · CONFIRMED — verify/McItemVerificationView.svelte:68-107
Each item navigation re-fetches and re-decrypts the whole scan (`getById` with scan, `openScan`) and re-reads every score row of the student, even when consecutive queue items are the same submission. Cache the last `(submissionId -> bytes)`. verify/McVerificationQueue.svelte renders all rows unkeyed, with no virtualisation, for large exams.

### 19. LOW · reuse/dup · CONFIRMED
- `ScannedSubmissionItem` (ScannedSubmissionsTable.svelte:10), `ScannedSubmissionItem` (ScanPreviewModal.svelte:130), `PreviewItem` (ScanPreviewDialog.svelte:11) and `MergeItem` are near-identical interfaces; keep one exported type (e.g. from `#lib/scan/scanActions`).
- ScoreGrid duplicates the total/grade computation (already known).
- `scan` page-note de-dup by text (UploadNotes.svelte:339) drops the second student's "Arrange pages" link when two notes have identical text.
- UploadButton.svelte:294 hard-coded `id="scanFiles"` collides if two instances mount.

### 20. NIT
- ExerciseStepper.svelte:183 prints `Σ {raw number}` without `$fmt`.
- GradingHeader.svelte:127 always appends "..." even when `displayId` is empty.
- ScanCanvasViewer.ts:126 stray blank line between the doc comment and `eraseStrokesAt`.
- `Math.max(...proj)`/`Math.min(...points.map())` in ScanCanvasViewer.ts:166,211-214 can throw RangeError for very long strokes (>~100k points).
- scanZoom.ts wheelAction: trackpad pinch (many tiny ctrl+wheel events) zooms 0.25 per event.
- ScannedSubmissionsTable.svelte:140 unkeyed `{#each rows}` with per-row Menus while sorting.
- ScoreRow.svelte:188: `role=button` div wraps an input and buttons (nested interactive); keydown of the inner reset button bubbles to onSelect.
- GradingSession.svelte:343-346 comment about edits only holds for strokes (see 4).

## Clean
- Result persistence goes through repositories everywhere in the slice (scoreRepository, submissionRepository, studentRepository, saveSubmissionScores); no direct Dexie access; hybrid mode untouched. emitExamChanged is done inside the repositories.
- Blind grading: the grade UI shows only the pseudonym join key (GradingHeader); names appear only in manual/scan-management views by design.
- XSS/injection: no `{@html}`/innerHTML in the slice; objection text rendered as text with `whitespace-pre-wrap`; OMR option text through `unescapeLatex` as text.
- Object URLs: ScanPreviewDialog revokes on close/destroy/seq change; decodePngBytes revokes in `finally`; thumbnails are data URLs (no blob leak). ImageBitmap not used. Listeners: all window/document listeners in ScanCanvasViewer, palmGuard, GradingSession, ScanZoom, resizeDrag have matching removal; rAF handles cancelled; PDF doc destroyed on switch/unmount (`pages.destroy`); `releaseCanvas` used on switch.
- Save-race handling for fast Next/Prev is sound: `switching` flag + `settleBeforeSwitch` flush; `loadSeq`/`loadedFor` guards; `strokesSubmissionId` ownership; `editRev` marks clean only if no edit during save; snapshot of strokes/scores taken synchronously; AI-layer 412 merge path.
- Keyboard: arrows/Enter in GradingWorkspace skip inputs, modals and repeat; resizeDrag stops propagation for its arrows; ScoreRow Enter stops propagation.
- Runes: `$effect.pre` blocks at end of scripts with `untrack`; `$state.raw` for records; route keyed by `page.url.search` for passes; no legacy syntax found.
- ScoreGrid/ScoreInputCell clamp through `scoreToWrite`/`parseDecimal` (invalid or out-of-range never written, blank clears only existing); paste import restricts to 0..max and the student's version exercises, carries OMR rows.
- Files > 600 lines in slice: McItemVerificationCard 691, ScanCanvasViewer.svelte 620, GradingSession 615 (known list, not re-reported).
