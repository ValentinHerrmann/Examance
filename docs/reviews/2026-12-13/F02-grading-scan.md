# F02 review: frontend/src/lib/{grading,scan,qr,pdf}

## Coverage

Every non-test source file in the slice was read completely (ttf/woff2 font binaries skipped). Line counts (wc -l):

grading/: agentSuggestions 157, annotationMerge 43, autoScore 109, checkStats.svelte 46, closingRemark 122, exerciseCrop 49, exerciseGuard 79, exercisePass 180, exercisePassLoad 56, exerciseRegions 153, focusLayer 45, gradingSheet 61, gradingStore 269, gradingTargets 96, manualRoster 2, manualVersionGroups 29, markFont 17, mcBoxOptions 52, mcBulkReview 60, mcCropRender 213, mcExamLoad 31, mcExerciseHash 137, mcGroupLabels 21, mcRerun 235, mcScore 301, mcVerification 552, omrOverlay 275, omrRegistration 507, omrResult 97, omrSettings 278, omrShape 678, omrTemplateChoice 73, omrTemplatePins 146, omrTemplatePrep 380, omrTrainingSample 163, omrUri 47, partScores 68, printedText 46, reviewStore 57, scanPrefetch 37, scoreBoxLayer 133, scoreBoxes 156, scoreEdits 49, scoreInput 14, scoreService 148 (read to line 417 of the concatenated listing), solutionLayout 17, solutionPreview.svelte 60, strokeGeometry 110, strokeHistory 46, strokeRenderer 140, submissionResolver 29.
scan/: bookletAssembly 173, ingest 678, pageArrangement 104, pageGrouping 325, qrText 19, scanActions 499, scanPdf 186, scanReport 92, scanVersions 30, scanViewport 19, straighten 102.
qr/: booklet 135, cutCorner 24, examCopies 189, stickerSheet 149.
pdf/: embedpdf 308, labelKit 210, pdf-worker.d.ts 5, pdfjs 23, renderPages 194, richText 183, tap 48, unicodeFont 35, wheelZoom 8.

Also read for tracing: lib/exam/pageCodes.ts, lib/utils/studentQr.ts, db/schema StudentRecord, analytics/csvExport csvBytes (guard), lib/services/pseudonymRekey pseudonymFor. omrWorker.ts (outside the slice) was read only around exerciseResult/computeMcScore callers.

## Findings

### 1. high · correctness/data-loss · CONFIRMED
`frontend/src/lib/scan/ingest.ts:498-514` (`mergeScannedStudent`): the merge starts from `...scanned` and re-adds a hand-picked list of the existing row's fields. `rosterStudentId` and `examOverrides` (StudentRecord, schema.ts ~376-378, added by #374 courses) are not in the list, so they are dropped. Scenario: a class taken over from a course (`courses/examSync.ts` links rows through the sealed `rosterStudentId`), the teacher scans the exam, the scan's student save replaces the sealed record and the link plus the per-exam overrides are gone; the next course sync no longer finds the row (`claim(row, byId.get(row.rosterStudentId))` at examSync.ts:60) and offers a duplicate/relink and overwrites overridden fields. `frontend/CLAUDE.md` says any student writer must merge so nothing is lost, and the enumerated-field pattern breaks with every new field (the same problem `omrMeta` handling in mcScore avoids with "spread first"). Fix: `{ ...existing, ...scanned-only fields }` i.e. start from `existing` and only fill empty name/number/fallbackCode and the raw/pseudonym fields from `scanned`; add a regression test (there is none for `mergeScannedStudent`).

### 2. high · correctness · CONFIRMED (trace)
`frontend/src/lib/grading/omrTemplatePrep.ts:348-379` (+ `omrTemplatePins.ts:47-54`, `omrTemplatePrep.ts:157-162`): `prepareOmrTemplate` calls `saveOmrTemplateEncrypted(... exercisesHash ...)` before it decides the result is `'stale'` (zero bubbles, or pages with < 4 fiducials). Failure scenario: the first capture misses links (bad compile, engine fallback, flaky resource) and returns `status: 'stale'`; `loadCurrentOmrTemplate` throws once, but the broken payload is now stored with the current hash. Next call: `existing.record.exercisesHash === hash` returns the broken payload silently, `omrTemplateStatus` reports `ready`, `pinOmrTemplate` seals and uploads the broken payload as the permanent pin ("server keeps the first pin of a layout"), and every scan is then read against it (MC rows `failed`/misread, or no OMR at all). Fix: persist only when `status === 'ready'` (or store the status and treat stale as absent), and never pin a payload with `totalBubbles === 0`.

### 3. medium · correctness/robustness ("never drop a scanned page") · CONFIRMED
`frontend/src/lib/scan/ingest.ts:309-356, 603-621`: `ScanPass.scan` has no per-file/per-page error handling. `PDFDocClass.load(fileBytes, { ignoreEncryption: true })` (line 321, a file pdf.js opened fine but pdf-lib rejects), `getContext("2d")!` returning null in `renderPage`, or any render throw rejects `ingestScans` before a single booklet is saved (saving only starts after all files are scanned, line 632). One odd file in a 30-file upload therefore loses the whole upload, and `IngestWarning` has no kind for it (only `pdfUnreadable` at open time). Fix: catch per file (and per page), push a warning (`pdfUnreadable`/new `pageFailed`), keep the remaining pages; a page that cannot be read must still be appended as a loose page so it is not dropped.

4. **medium** — Security/privacy finding, tracked in a private security advisory (A16).

### 5. medium · memory with large PDFs · PLAUSIBLE
a) `scan/scanViewport.ts:11-19` + every renderer (`ingest.renderPage`, `mcRerun.renderScanPage`, `mcCropRender.renderScanPage`) render at `scanScale 3 × factor` with no pixel cap. Only A3 (±5 %) is normalised; a scan PDF with an A2/A0 or a 1 pt-per-pixel image page (the comment names that case) produces e.g. 7000×10000 canvases plus a same-size `getImageData` (~290 MB) and, for landscape sheets, two more full copies via `halfImage` (`scanPdf.ts:177-186`) alive at once. Fix: clamp the viewport to a maximum pixel count (and fail the page with a warning instead of crashing the tab); consult `lowMemoryDevice()` (frontend/CLAUDE.md).
b) `ingest.ts:200-209, 216, 319`: `openSources` opens every uploaded PDF at once (`new Uint8Array(await file.arrayBuffer())` held by pdf.js), and `scan()` reads each file again with `file.arrayBuffer()` for pdf-lib. Each file is therefore held twice, all files' pdf.js copies are held for the whole pass, and every `PdfPageRef.doc` keeps every pdf-lib document alive until the last booklet is saved (`ingestScans` 632-652). A 40-file, 400 MB upload needs well over 1 GB. Fix: open sources lazily per file (the page count for progress can come from a cheap first pass that destroys the task), and keep refs by file index.
c) `mcCropRender.ts:36-59`: `renderScanPage` copies (`pdfBytes.slice()`) and re-parses the whole scan PDF for every crop (once per verify item, and again per question in `omrTrainingSample.buildTrainingSamples`). On a 40-page 20 MB scan that is 20 MB copy + full document load per MC item. Fix: cache the loaded `PDFDocumentProxy` per submission for the verify card (or accept a doc) and destroy it on submission change. Also the canvas is not released if `render()` throws (line 54, no try).
d) `omrRegistration.ts:154-184, 228-242`: `floodFillBlob` allocates a 4-element array of arrays for every dark pixel; `squareBlobs` runs it over the whole page for every tilt measurement (called for every page of an upload via `readPage`). Use four explicit neighbour checks; cost is large GC churn on dense scans.
e) `solutionPreview.svelte.ts:27-44`: `done` memoises PNG data URLs (1600 px wide, whole solution pages) per exercise forever; a long grading session accumulates tens to hundreds of MB. Add an LRU of a few entries.

### 6. medium · scoring correctness · CONFIRMED (inconsistency) / PLAUSIBLE (partial credit)
`frontend/src/lib/grading/mcScore.ts:12-42` (`computeMcScore`):
- `sc`/`tf` return the signed `penalty` itself when it is negative (line 40): not clamped to 0 and not bounded by `maxPoints`, so a wrong single choice can score e.g. -2, contradicting docs/user/exercises.md:126 ("an exercise never drops below zero points") and the `mc` branch's clamp. `mc` uses `Math.abs(penalty)` while `sc` only reacts to a negative sign, so the same stored `penalty = 0.5` penalises an MC question and not an SC question. The `omrOverlay.drawMarkedStamp` (275-line file, line 142) prints `-|penalty|` next to every wrong ticked box regardless of type, so for an `sc` with a positive penalty the stamp says "-0,5" while the score is 0, and for `mc` it shows a deduction that the 0-clamp may swallow. Decide the rule once (clamp at 0, `Math.abs`) and use it in both branches and the overlay.
- `mc` awards exactly 1 point per correct option (`numCorrect - |penalty|·numWrong`), clamped to `maxPoints`; it does not scale by `maxPoints / correctAnswers.length`. If `maxPoints` (parsed from `\BE`, exerciseEditorSave.ts:31) differs from the number of correct options (3 correct options, 6 points; or 4 correct options, 2 points = full marks after two ticks), partial credit is wrong. Needs an owner decision; verify how `\BE` is set for MC questions.
- `mcExerciseHash.ts:207-216` leaves `maxPoints` out of the answer-key hash, so a changed maximum does not mark the OMR template stale and no re-score is triggered; stored `score`s keep the old value until a re-run. (Low, PLAUSIBLE.)
Other scoring pieces traced and fine: `stampScore` clamps to [0,max] and rounds; `partTotal` caps at max and returns null until all parts are set; `planRow`/`totalOf` only set a total when every exercise has a number.

### 7. medium · correctness · CONFIRMED
`frontend/src/lib/grading/mcRerun.ts:219-230` (`changeSubmissionVersion`): the boolean from `rereadWithVersionTemplates` (false when the target version has no template, or the scan cannot be opened) is ignored; the new `versionId` is saved and `staleDetection` rows are trashed anyway. The doc comment promises "a failed re-read leaves the paper as it was" and that trashing "loses nothing because re-reading makes it again", which is false here: the unchecked OMR rows of questions missing from the new version go to the trash and nothing new is read. Fix: if `reread === false`, do not save the version / do not trash, and return the failure to the caller.

### 8. medium · robustness / agent bridge · PLAUSIBLE
`frontend/src/lib/grading/strokeRenderer.ts:62-103` (`drawStroke`): `check*`/`missing`/stamp/text branches dereference `p = pts[0]` without a guard (`p.x`). Strokes are `JSON.parse`d from the decrypted annotation layer (`annotationMerge.ts:35`, `scanActions.ts:426`) and the layer can be written by the AI connector (#361). One stroke with an empty `points` array makes `drawStrokes` throw for the whole page (grade viewer, graded-PDF export, merge after 412). Same layer: unlimited `text` length/lines and `fontPx` from an agent are drawn unclamped (`markLines` has no line cap; the cap is only checked by callers). Fix: validate/normalise strokes when loading a layer (drop or skip points-less strokes, clamp `fontPx` to `TEXT_MARK_SIZES`, cap lines) and make `drawStroke` return early without `p`.

### 9. medium · correctness (silent loss of pages) · PLAUSIBLE
`frontend/src/lib/scan/ingest.ts:257-265` (`decodeQr`): any exception from the QR pool is swallowed (`return []`, "No QR on this page"). If the worker crashes (WASM load blocked, OOM), every page then has no code and `BookletCollector.addPage(null,…)` attaches it to `current` (pageGrouping.ts:78-80), i.e. all following pages are merged into the previous student's booklet with no warning. Separate "no QR found" from "decode failed": count failures and push a warning (new kind) / abort when the pool errors twice in a row.

### 10. medium · data integrity · PLAUSIBLE
`frontend/src/lib/scan/ingest.ts:533,555-557,570-573,591-593`: `saveBooklet` proceeds when `deps.getSessionKey()` is null: `scanCt` stays undefined, `scanIv` becomes a zero IV, `saveStudentEncrypted(student, null)` runs, and `scoreRepository.saveMany(..., key=null)`. The assembled pages are then dropped without error ("never drop a page"). The key is documented as changing during a long upload (line 125). Fix: `if (!key) throw` before assembling.

### 11. low · correctness · CONFIRMED
`frontend/src/lib/grading/mcRerun.ts:186-203` (`rereadEach`): doc says "a failed fetch stops the run, never skips a paper silently", but `rereadSubmission` returns false for an undecryptable scan (line 143-147, only `console.warn`) and the loop ignores it; the counts object has no field for it, so the summary shows nothing. Add `unreadable` to `RereadCounts`.

### 12. low · correctness · PLAUSIBLE
`frontend/src/lib/grading/mcRerun.ts:42-57` (`spawnOmrRunner.send`): the `message` listener resolves on the first message without correlating request and response. `measureTilt` and `run` on the same runner concurrently would cross responses (callers today are sequential, so latent). Add a request id as `ScoreBoxLayer` does.

### 13. low · correctness · CONFIRMED
`frontend/src/lib/grading/agentSuggestions.ts:105-112` (`lastScorePerExercise`): comment says "keeps the last per exercise, preferring a manual correction", the code keeps the FIRST row once a manual row is held and the last otherwise; with two manual rows the earlier one wins. Either fix the comment or iterate so the last manual wins. Used by all MC queues and `studentNeedsGrading`.

### 14. low · correctness · PLAUSIBLE
`frontend/src/lib/scan/pageArrangement.ts:90-104` (`mergePlan`): a source without placeholders but with `length >= slotCount` is treated as slotted (slot i = printed page i+1), even if it holds loose/extra pages; its pages can then fill the wrong placeholders of the target. Check against page codes where available instead of position.

### 15. low · correctness · PLAUSIBLE
`frontend/src/lib/grading/manualVersionGroups.ts:21` and `scoreService.ts` resolver (`submissionResolver.ts:11`): maps keyed by `student.pseudonymHmac` instead of `joinKey(row)` (CLAUDE.md: "compare rows only through `joinKey()`"); mixed pseudonym versions (1 vs 2) in one exam would not match. Verify how the callers build the maps.

### 16. low · races · PLAUSIBLE
`scan/scanActions.ts` `rearrangeScan` (219-247), `straightenScanPages` (344-364), `restoreScanPages`, `mergeScans`: the read of `stored`, the PDF rebuild and the write `{...stored, scanCt…}` span long async work; a grading tab that saves ink in between is overwritten for `stored` fields not left out (rearrange/straighten/restore keep `totalScore`, `annotation*`). They refuse hand-graded scans only at load time. Re-read the row (or use `ifAnnotationIv`-style precondition) just before the write.
Also `splitScan`: `movedRow` only moves rows that have `detections`; a failed-alignment row (no detections) from a moved page stays with part 1.

### 17. low · quality/dead code · CONFIRMED
- `grading/manualRoster.ts` + `SHOW_ROSTER_TAB = false` (used in ManualGradingContainer/PasteImportModal): feature-flag dead code whose own comment says to delete it.
- `omrTemplatePrep.ts:55-77`: the `!isAuthenticated` branch (local Dexie exam) is dead under "every session is a server-account session".
- `omrTemplatePrep.ts` leaves the pdf.js document of `prepareOmrTemplate` undestroyed (line 334) and `any` casts at 58/233; `normalizeMcExercise` uses `as any` (mcExerciseHash.ts:120).
- `mcVerification.ts:193`: `studentMap.set(st.fallbackCode, label)` entries are never read (lookups use `joinKey`).
- `omrTemplatePrep`/`scoreBoxes` import graph: `scoreBoxes` pulls in the whole compile stack through `omrTemplatePrep`.
- `scanPdf.ts:35`: the straighten stack and `bookletAssembly.carryAttachments` path: `attachOriginals` with `earlier` only carries the `original-scan.pdf` attachment of the earlier doc (other attachments dropped), unlike `carryAttachments`.

### 18. low · reuse/duplication
- Page-to-canvas rendering exists five times: `ingest.renderPage`/`renderCodeSpot`, `mcRerun.renderScanPage` (ImageData), `mcCropRender.renderScanPage` (canvas, same name, different signature), `pdf/renderPages.pageToCanvas`, plus `components/grading/scanPageRenderer.ts:87`, `export/gradedPdf.ts:157`. Keeper suggestion: one `renderPageToCanvas(page, viewport)` in `lib/pdf/renderPages.ts` (with the pixel cap from finding 5a); rename the two `renderScanPage`s.
- QR dark-module run extraction is duplicated: `exam/pageCodes.ts:77-94 qrRuns` (to LaTeX) and `pdf/labelKit.ts:15-39 drawQr` (to pdf-lib). Share a `qrDarkRuns(text, ec)` generator.
- `PAGE_STRIDE = 100_000` (`exerciseRegions.ts:32`) is re-typed as a literal in `exerciseCrop.ts:26`; export it.
- `lib/pdf/labelKit.ts:5` imports `makeSafeText` from `components/stats/chartExport` (lib → components layering); move it into `lib/pdf`.
- `rowsBySubmission` (`exercisePassLoad.ts:37`) and `rewriteScores` (`mcBulkReview.ts:48`) rebuild arrays per element (`[...(map.get(k) ?? []), row]`, O(n²) per submission); `scoreService.totalOf` rounding is the known `Math.round(x*100)/100` family (not re-reported).

### 19. nit
- `pdf/labelKit.ts:62-66` `wrapText`: a single character wider than `maxWidth` pushes an empty line (`lines.push(line)` with `line === ''`).
- `pdf/renderPages.ts:26` `withDocument` does `void task.destroy()` (rejection unhandled); `pageToUrl` leaks the canvas if `toDataURL` throws; `renderPdfPages` ignores `MAX_WIDTH_PX` (only the two other entry points clamp it).
- `qr/examCopies.ts:175`: all students' pages are copied up front (`Promise.all(entries.map(copyPages))`); each copy duplicates its fonts/images in the output, so a class-size stack grows N times; `findStampTargets` does not destroy the task when `getDocument().promise` rejects.
- `omrOverlay.formatPoints` prints raw floats (`String(0.30000000000000004)`) if a caller passes unrounded values; `scoreBoxes` rounds first, other callers may not (known decimal-printer family).
- console noise in `omrTemplatePrep.ts` (known), `buildGradingSheet` warn.

## Clean

- OMR core (`omrShape.ts`, `omrRegistration.ts`, `omrSettings.ts`, `omrTemplateChoice.ts`, `omrResult.ts`): thresholds are validated and normalised (`normalizeOmrParams` never throws, order checks, NaN-safe), zero-size boxes/empty interiors/zero spread are guarded (`fitSimilarity` norm 0, `percentile`, `maskFraction`), homography inversion guards singular matrices, template-fit logic (0.8, 5 boxes) is consistent between ingest, re-run and `buildOmrScoreRecord`; a failed alignment leaves `score` undefined instead of 0.
- Review state handling: `mcScore.applyMcCorrection`/`setMcSelectedOptions`/`restoreOriginalDetection`/`confirmDetection` spread `omrMeta` first and preserve the `original` snapshot; `mergeRedetectionIntoVerified` never touches a failed reading or the teacher's selection; agent suggestions are consistently excluded from bulk confirm, re-read, join merge (`mergeCheckedRows`), stale-detection trash and MC queues.
- Scan assembly invariants: `assembleBooklet` verifies every page ref is placed exactly once (`PageLost`), `bookletLayout`/`fillSlots`/`fillEarlier` always keep duplicates, loose, other-version and extra pages; split/merge/rearrange keep the A3 original and write the new part before shrinking the old one; rearrange compares `scannedSources` before writing.
- Multi-sheet grouping logic (`BookletCollector`, `resolveIds`, `LearnedIds`, version mixing) traced; ambiguous sticker IDs never learned, a name must agree before an ID moves pages between named booklets.
- Exports: scan report CSV goes through `csvBytes` (formula guard); pdf.js is only reached through `loadPdfjs` (the sole `pdfjs-dist` runtime import is its worker URL), copies are made before `getDocument` where the bytes are reused, `releaseCanvas` used on the hot paths.
- Auto scoring and part scores (`autoScore`, `partScores`, `gradingSheet`, `exercisePass`, `gradingTargets`, `exerciseRegions/Crop/Guard`, `scoreService`): clamping to [0, max], null-until-complete semantics, manual-override inference and "never delete a row carrying OMR data" verified; stepper/target index functions handle -1 and empty lists.
- Training-sample donation (`omrTrainingSample.ts`): no exam/submission/pupil ids, random per-box token, numeric features clamped/NaN-rejected.
- No `{@html}`/`innerHTML` use anywhere in the slice; no unbounded `$effect` code (slice is plain TS; `checkStats.svelte.ts`/`solutionPreview.svelte.ts` use generation counters correctly).
- Files > 600 lines in the slice: `ingest.ts` (678) and `omrShape.ts` (678), already on the known list.
