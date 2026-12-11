# Frontend reuse map

Before writing a helper, component, dialog or flow, grep this file; add every new shared part here. Policy: root CLAUDE.md "How we build". Paths are relative to `frontend/src/lib/` (`components/…` = `lib/components/…`) unless they start with `routes/`. Extend these parts, never fork them.

## Scores, saving and backup

- Every score save → `grading/scoreService.ts` (`saveSubmissionScores`, `createStudentWithSubmission`).
- A score save's find-or-create of a submission → `grading/submissionResolver.ts` (one creation per pseudonym via `utils/keyedOnce.ts`, kept across map rebuilds).
- Both manual-grading directions → `manual-grading/ScoreGrid` (`orientation`).
- Grading score rows (exercise and part) → `grading/ScoreRow`.
- Score edits → `grading/scoreEdits.ts`.
- Every export → `export/ExportOptionsModal` (readable ZIP and/or the password-protected backup with "without exercise texts").
- Backup inputs → `export/BackupFields` (also used by the Archive tab).
- Checkbox list, progress bar and ZIP run of a raw export → `export/ExportOptionList`, `ExportProgressBar`, `runZipExport` (modal and the Results Archive tab).
- Plain ZIP of a raw export → `export/zip.ts` `ZipBuilder`; its `manifest.json` (`export/zipManifest.ts`) is read back by `archive/zipImport.ts` (see ui_shell.md "Raw exports").
- Graded PDFs of a whole exam → `export/examExport.ts` (`loadResults`, `forEachGradedPdf`; the ZIP export and result sharing both use them).
- Burned-in graded PDFs → only `renderGradedPdf` (`export/gradedPdf.ts`; pass `studentName` for the red name header, #213).
- Combined graded print PDF → `renderCombinedGradedPdf`.
- Review printing in PDFs → `export/reviewPrint.ts` (`ReviewPrintOptions`, combinable parts); `DEFAULT_REVIEW_PRINT` lives in `export/reviewPrintDefaults.ts` so eager UI does not import the PDF code.
- An SVG drawing as PNG, SVG or vector PDF → `components/stats/chartExport.ts` (`svgToPng(markup, fit)` with `PNG_FIT` or `PNG_4K`, `svgToPdf(markup, title, { paper?, fonts? })` onto a page, `fonts: embedUnicodeFonts` from `lib/pdf/unicodeFont.ts` for any Unicode text (its `boldMeasure()` measures in that font); only `rect`/`line`/`path`/`text`); text for the standard PDF fonts → its `makeSafeText`. Charts and seating plans use it.
- Review print choice → `components/export/ReviewPrintOptions` + `export/reviewPrintPrefs.ts` (export dialog, Archive, Scan page, Share page; `docs/dev/grading_review.md`).
- Examtimer file and link → `lib/export/examTimer.ts` + `exam/ExamTimerDialog` (#265, `docs/dev/time_extensions.md`).
- Exam statistics records (#238) → `analytics/statisticsSnapshot.ts` (build, stand-in rows, remap), `repositories/statisticsRepository.ts`, `analytics/statisticsSync.ts` (result writers call `markStatisticsDirty`).
- Delete dialogs' keep choice for statistics → `stats/KeepStatisticsOption`.
- Direct result writes to the server → `services/resultsMover.ts` `serverResultWriters` (the mover and the archive import).
- Stored hybrid submissions (row plus scan/annotation blob, #414) → only `db/submissionRows.ts` (`getSubmissionRow(s)`, `putSubmissionRows`, `deleteSubmissionRows`, `submissionTables()` for a transaction scope); callers go through `submissionRepository` (list option `SubmissionListOpts`, `docs/dev/storage_modes.md` "Submission blobs").
- Telling exam pages that an exam's data changed (#414) → `stores/examChanges.ts`: `emitExamChanged(examId)` after every write of exam-scoped data (repositories, result shares, deliveries, the offline-queue replay; `emitAllExamsChanged()` for exercise library writes), `watchExamChanges(examId, reload, { minGapMs, staleAfterMs })` to reload debounced and throttled (`flush()` runs a pending reload now, or a stale one with `staleAfterMs`; `loaded()` marks a successful load). The exam sidebar's data → `exam/examHeader.ts` `loadExamHeader` (one `GET /exams/{id}` with its embedded exercises via `examRepository.getWithExercises`).
- A submission's scan → `submissionRepository.getScan` (server: raw bytes from `GET …/submissions/{id}/scan` through `api.getBinaryWithHeaders`, IV in `X-Scan-Iv`; hybrid: the blob) or `getById` (whole; `{ scan: false }` for the annotation layer only); scans never come inside JSON. The next student's scan ahead of time → `grading/scanPrefetch.ts` `ScanPrefetch` (one held, ciphertext only).
- A repository's queued server write → `repositories/serverWrite.ts` (`serverWrite`, `serverDelete` with the trash group, `resultWriteRefused` for a results write the `server_results` gate refused; the older repositories still hand-roll it).
- GDPR audit entries → `gdpr/audit.ts` (`requireSessionKey`, `sealAuditEntry`).
- CSV bytes → `csvBytes` (`analytics/csvExport.ts`).

## Print, labels and page codes

- Printed labels and slips → `pdf/labelKit.ts` (vector `drawQr`, `fitText`, `wrapText`).
- Sticker payloads → `formatStudentQr` / `stickerRawOf`; names in little room → `abbreviateGivenNames` (`utils/studentQr.ts`).
- Printed student label → `printedLabel` (`qr/stickerSheet.ts`).
- QR codes printed onto exam copies → `qr/examCopies.ts` (corner-tab geometry only in `qr/cutCorner.ts`; scans are never covered).
- Page codes → `exam/pageCodes.ts`.
- Writing pages (extra pages, also those filling whole sheets, and the extra sheet) → `\SA@writingpage` in `Schulaufgabe.sty`.
- Exam step draft without the filling pages → `buildExamLatex(…, { fill: false })` and the `draft` cache variant (`ExamPreviewPanel draft`).
- Exam-independent extra sheet → `compileExtraSheet` (`exam/examPreview.ts`, #228).
- Multi-sheet settings (scan aids one by one, #272: `digitalGrading` = corner markers `ohnemarken`, greys out scan upload; `cutCorner` `ohneecke`, forced on for personalised copies; `foldStrip` `ohnefalz`; page codes and sticker spots on their own; personalised copies keep the QR box) → `printSettingsOf`; sticker spots → `stickerPagesOf` (`exam/printLayout.ts`).
- Saving print layout → only `saveExamLayout` (`exam/saveExamLayout.ts`; the Layout step autosaves every look option, the Print step keeps only the booklet offset).
- Name line → `printsNameLine` (paper grading may print only the QR box, #272).
- Layout templates → `exam/layoutPresets.ts` (`LAYOUT_PRESETS`, `effectiveTemplates`, `matchPreset`, `replacedTexts`; per-account overrides at `/user/layout-templates`, #279) and `exam/LayoutTemplateRow`.
- Layout page's setting list → `LAYOUT_FIELDS` (`exam/saveExamLayout.ts`; templates keep every field in it).
- Layout step preview → `exam/layoutSample.ts` (one sample exam compiled once per tab, cache kind `layout-sample`).
- Booklet imposition (fold mark, per-exam offset, calibration `bookletTestSheet`), per-copy files and large-print A3 copies (`scaleToA3`) → `qr/booklet.ts`.
- Every render of a scanned page → `scan/scanViewport.ts` `scanViewport` (an A3 copy is drawn at A4 geometry).
- Stored-scan rebuilds (placeholders, attached A3 original via `carryAttachments`, A3 split, a tilted page turned straight through `straightenPage`) → `scan/scanPdf.ts`.
- A page's tilt → `scan/straighten.ts` (`estimateSkew`, `shouldStraighten`, `TILT_NOTICE_DEG`); never turned unasked: the teacher confirms each page in `scanning/StraightenPagesDialog` `open(targets)`, one scan or all of them; the scan list's marker reads the submission's `tiltedPages` count.
- An upload's notes (unplaced, inferred, tilted and extra pages, unknown or shared IDs, with their dialog links, and the scan report download) → `scanning/UploadNotes`.
- Scan preview (decrypts and shows one stored scan, stale-open safe) → `scanning/ScanPreviewDialog` `open(item)`.
- Split, delete, merge, assignment, page arrangement and straightening (`loadScanTilts`, `straightenScanPages`, undone by `restoreScanPages`, opened through `StraightenPagesDialog` `restore`), the orphaned unmatched-student cleanup (`removeOrphanedUnmatched`) and whether a submission has marks (`hasInk`, the server list's `hasAnnotations` included) of stored scans → `scan/scanActions.ts`; slots, placeholders and loose pages of a hand arrangement or a merge (`mergePlan`) only through the pure `scan/pageArrangement.ts`, its dialogs `scanning/RearrangePagesDialog` `open` (#381) and `scanning/MergeScansDialog` `open(item, all)` (merge or assign; the unmatched list `scanning/UnmatchedScans` opens it).
- Scan ingest pieces: what a page's codes say, sticker IDs (`stickerIds`, `LearnedIds`), booklet grouping and resolution (`BookletCollector.resolveIds`), layout and back-page inference → pure `scan/pageGrouping.ts`; a booklet's PDF and joining an earlier scan → `scan/bookletAssembly.ts`; where every page went → `scan/scanReport.ts` (CSV download).
- A submission's MC re-read with its version's templates → `rereadWithVersionTemplates` (`grading/mcRerun.ts`).
- A scanned page is never dropped (#220, `docs/dev/multi_sheet_exams.md`).
- PDF page renders → `pdf/renderPages.ts` (`renderPdfPages`: thumbnails plus link rects; `renderPdfPage`: one page at its shown width; `renderPdfContent`: pages cut down to their content).
- Sheet sketch → `exam/sheetSketch.ts` (pages incl. extra and filler pages, `focusPageOf`, `nameInfoOf`, `pageElementsOf`, info text as plain lines `infoTextLines`) and `exam/sketch/SheetSketch` (focus page with numbered callouts, `PageInfo` panel, thumbnails; from xl the card fills the screen through `fillViewport` and never scrolls; `SketchPage` draws every option, sample names included).
- Section labels with ⓘ → `help/SectionHeading` (Print step, Exam step tabs).
- Print step → `exam/PrintPlan` (jobs, readiness, ticks; preview via `ExamPreviewPanel` `bind:status`, showing only what is printed through `PrintPlan` `bind:shown` + `sheets`/`currentOnly`; sticker and copies PDFs from `StickerSheetForm` `onPdf` + `bind:create`, shown as `extraPanes`).
- Pinned print layouts (read, pin, remove, scan candidates) → `grading/omrTemplatePins.ts`; per-page template choice → `readWithTemplates` (`grading/omrTemplateChoice.ts`, #239); pin list → `exam/OmrPinList`; OMR template status → `omrTemplateStatus` (`grading/omrTemplatePrep.ts`).
- Scan registration → `grading/omrRegistration.ts` (#187); printed score boxes → `grading/scoreBoxes.ts`.

## Dialogs and UI primitives

- Exercise editor from a list or grading page → `exercises/LazyExerciseEditorModal` (loads CodeMirror on open, #414).
- Confirms → `ui/ConfirmDialog` (`busy`, `error`, `confirmDisabled`).
- Icon-badge dialogs → `ui/HeroDialog`.
- Backup/recovery codes → `security/SetupCodesDialog`.
- Every vault open → `openAcceptingChange` + `security/EnvelopeChangedDialog` (changed key copies, #180).
- Factor cards → `security/FactorCard`; admin feature tables → `admin/FeatureMatrix` (hidden app modules per row: `admin/ModuleBlocks`).
- Whether a part of the app shows (app modules, #219) → `modules/modules.ts` (`$moduleOn`, `moduleEnabled`, `modulesForPath`, `applyModuleSwitch`, `moduleNeeds`; course tabs `courseTabsShown`, grade tabs `GRADE_TAB_MODULES`); the switch tree → `modules/ModuleToggles`; exam steps of switched-off modules → `visibleExamSteps`/`stepHidden` in `layout/examNavItems.ts`; main menu → `layout/mainNav.ts`; home tasks → `home/homeData.ts` `shownTasks` (`docs/dev/app_modules.md`).
- Passkey and code steps of sign-in and reset → `services/secondFactor.ts`.
- Passkey ceremony helpers (pinned credentials, conditional mediation, `isCeremonyCancelled`, `hasPlatformAuthenticator`) → `webauthn/client.ts`; passkey autofill → `auth/passkeyAutofill.ts`; device sign-in hints (`bg_passkey_unlock`, opened-by, nudge) → `auth/passkeyDevice.ts`; `[unlock]` timings → `auth/unlockTrace.ts` `timed()` (#424).
- Opening the data of a signed-in account with one factor (password, recovery code, optional passkey) → `security/VaultUnlockStep`; resume screen → `unlock/ResumeStep`; recovery after a reset → `unlock/RecoveryStep`.
- Lock vs sign-out → `db/hygiene.ts` `lockSession({ signOut })` (only the idle lock keeps the server session).
- Dirty-form close confirms → `utils/dirtyClose.svelte.ts`.
- Notices floating over the scan or the page → `ui/FloatingNotice` (`placement` top over a scroller, bottom as a snackbar; `show`, optional link, action, timeout, draining `progress` bar, `onClose`; `show` returns an id, an owner hides only its own notice with `hide(id)`).
- A popover at a screen point → `ui/Popover` `anchorPoint`.
- Element filling the rest of the screen without making `.app-main` scroll → `utils/fillViewport.ts` action (`sticky` sizes a sticky column to the visible area, its last child on the screen bottom; `cap` sets only the max-height and takes off any overflow left in `.app-main`, as `ui/TableScroller fill` uses it; no `calc(100dvh - …)` guesses).
- Drag-to-resize edges → `utils/resizeDrag.ts`.
- Setting choices as tiles (icon, title, short line; `onHighlight` stresses its part in the Layout preview; `dense` for title-only tiles) → `ui/OptionTile`.
- Layout step's dense setting rows (label left, title-only tiles, one explanation line) → `exam/LayoutChoiceRow` (`menu` snippet for controls beside each tile): radio groups, and with `type="checkbox"` on/off settings (an on/off whose two cases need a word each is two radio tiles; confirmations, status ticks and list selections stay plain checkboxes).
- Text fields → `ui/inputStyles.ts` `controlClass` (field background `--color-control`, darker `--color-control-line` border, so a field never looks like a tile; also the LaTeX editor, #272).
- Forms that save themselves (no Save/Discard: exam tabs, grading, score grid, OMR and LaTeX package settings, exercise editor for an existing exercise, #232; create forms, "Save as new version", multi-row dialogs and confirm steps keep a button) → `utils/autosave.ts` `createAutosave` (debounced `schedule`, `track` for immediate saves; compare edits in their stored form, e.g. `extraNotesKey`; invalid input is never written) with status icon `ui/SaveStatus` in the card or tab header (icon only, words in a tip through `help/InfoTip` `icon`; a failure also shows its text, #358).
- Card title beside its pills (never squeezed) → `utils/titleRowLayout.ts` (`planTitleRow`, used by `ui/ExpandableCard`).
- Default `Badge` size for one region → `ui/BadgeScope` (the card's chip row).
- Text order in lists people read → `compareText` (`utils/listSort.ts`, natural, case-insensitive); byte-stable order (hashes, fingerprints, cache keys) → `compareCodeUnits` (`utils/compare.ts`); a bare `sort()` is a Sonar bug (S2871).
- Selection toolbar → `ui/SelectionToolbar` (stays visible with greyed-out actions and their reason; select-all with the count, `bare` inside a card, `end` for order and add); selection state `utils/selection.svelte.ts` `Selection` (also exam list and library through `ExpandableCard` `onSelect`).
- Multi-item field edits → `common/BulkEditDialog` + `lib/bulk/bulkEdit.ts` (exams: `dashboard/ExamBulkActions`, which also owns the exam list's single delete and export; exercise groups: `exercise-library/BulkGroupFlow`, group metadata only through `saveGroupMetadata`; #261).
- Write queues → `utils/writeQueue.svelte.ts`; long-press → `utils/longPress.ts`.
- A deadline on a request that must not hold a page on a spinner → `utils/withinTime.ts`.
- Overview lists, previews → see `docs/dev/ui_shell.md` (`ui/FilterLayout`, `ui/CollapsibleSection`, `ui/ExpandableCard`, `common/DeleteWithUsageModal`, `stores/previewFlow` + `common/PreviewHost`).
- Cross-links → `ui/LinkButton` (dialog in place), `ui/CrossLink` (page in a new tab), hrefs from `utils/links.ts`.

## Grading UI

- Pointer input, strokes, palm guard, scratch-out, undo: see "Grading input and saving" in `docs/dev/grading_by_exercise.md`.
- Strokes → only `grading/strokeRenderer.ts` (any `StrokeContext`: a canvas, or the connector's pdf-lib writer `bridge/pdfStrokes.ts`); mark fonts, extents and text wrapping only `grading/strokeGeometry.ts`.
- Closing remark → only `grading/closingRemark.ts` (placement below the score table, flush right, the PDF gate).
- AI marks: unconfirmed ones orange and dropped from every PDF; told apart, confirmed (per part through `partsReviewedAt`, `confirmAgentPart`, #237) and merged only through `grading/agentSuggestions.ts`; a 412 on the layer through `grading/annotationMerge.ts` (#361).
- Connector start commands → `agents/connectorSnippets.ts` + `settings/ConnectorSnippets`.
- Strokes glowing before they vanish → `drawGlow` (`grading/strokeRenderer.ts`).
- Annotation undo/redo → `grading/strokeHistory.ts` + `grading/annotationUndo.ts`.
- Grading viewer hover shadow → `components/grading/hoverGhost.ts`; opening a scan PDF and measuring its pages → `openScanPdf` in `components/grading/scanPageRenderer.ts`.
- Toolbox stamps and folding into drawers → `grading/toolbarLayout.ts` (`STAMPS`, `toolbarFit`: every stamp, then 40px buttons, then three drawer steps by the room on its main axis, never scrolls; drawing tools and stamps only; the view switches Focus and Solution are `grading/GradingViewSwitches` in the header row) with `grading/StampGlyph` and `grading/StampDrawer` (a flyout via `ui/Popover` `right-start`/`left-start`).
- Score card → `grading/ScoreCard` (floating in the side rail of `GradingWorkspace` from `md`, a sheet on phones; viewer `inset` keeps the page beside the rail; `strip` makes it a one-row strip in `SolutionPanel top` while the solution is open in the full review; an exercise pass from `md` has no card, its points field is `GradingHeader score`).
- Sample solution of the current exercise → `grading/SolutionPanel` + `lib/grading/solutionPreview.svelte.ts` (full-height rail column right after the toolbox, compiled without scan aids into the `solution` cache variant, #237; solution and scan split 40/60 only through `lib/grading/solutionLayout.ts`).
- Stamp targets in grading order (parts instead of their exercise's total, read-only once an exercise has parts) → `grading/gradingTargets.ts`, named only through `targetTag`.
- Walking targets → `grading/ExerciseStepper` through `stepTargets` (MC questions skipped, #367; `stepActive` steps on from a skipped active target); left/right chevrons; leaving either end asks before switching the student in `GradingWorkspace`, in an exercise pass it moves on without asking; `details` makes it the pass header's field with AI and objection badges and the exercise total, chevrons only with more than one target; student arrows live in `GradingHeader`.
- Which exercise owns which area of the scan → `grading/exerciseRegions.ts` (from the printed score boxes); the question before a mark lands elsewhere → `grading/exerciseGuard.ts` + `grading/ExerciseSwitchDialog`; dimming → `grading/focusLayer.ts`; both driven by `components/grading/exerciseFocus.ts` (#234/#235).
- Grading review threads (objections, replies, in-place republish) → only `lib/sharing/reviewService.ts`; held replies → `reviewService.holdDraft` (`GradingReviewRecord.drafts`); fully answered review (#280) → `lib/sharing/reviewStatus.ts`.
- Review UI → `grading/ReviewThread` (only inside the dialog), `grading/ReviewDialog` (every width, opened from the score row's badge; also the send step), one-row `grading/ReviewReplyBar`, read-only Results tab `sharing/ReviewOverview` (`lib/sharing/reviewOverview.ts`, never locks; `loadReviewOverview(examId, records?)` takes records already read, `keptRecordOpen` judges one kept record, `openRowCount` counts open rows, as the home task does).
- Grading key rows (rounded threshold, points for a maximum) → `analytics/gradingKey.ts` `gradingKeyRows` (summary PDF, student result page); what a student may see of the class → `sharing/classInfo.ts` `shareClassInfo` (fully graded papers only, `classStatsAvailable`), shown by `sharing/ResultClassInfo` (#413).
- Delivery badges of the Share table → `lib/sharing/deliveryBadge.ts` (a delivery without a live share is `revoked`).
- Bulk MC review marks → `grading/mcBulkReview.ts`.
- Result sharing → `lib/sharing/` (`shareCrypto`, `channels` plus its step in `delivery.ts`: a new delivery way is a channel there, `docs/dev/result_sharing.md`); channel availability → `channelUnavailable` (greyed out with the reason, never hidden); which factor a channel may carry → `channelCarries` (also the review reply mail).
- Sticker/copies for chosen students → `sharing/StickerSheetForm` `pick` prop with `chosenEntries`/`pickerRows`, `sharing/stickerEntries.ts`, opened from the Print step by `exam/PrintSingleStudents` `open` (also wrapped by `StickerSheetDialog`).
- Sending documents to students (#427) → the owner-neutral run `lib/sharing/sendRun.ts` (`openRun`: links, PDFs, deliveries, one link per student via `storeStudentShare`), the page state `sharing/sendForm.svelte.ts` `SendForm` and the four steps `components/sharing/SendSteps` (`ShareStudents`, `ShareChannel`, `ShareOptions` with `examOptions`, `DeliveryPreview`, active links, confirms). Exam wrapper `shareService.shareResults`, criterion-sheet wrapper `sharing/sheetShare.ts` (`shareSheets`, `sheetUse/SendTab`). Who owns a link → `api/resultShares.ts` `ShareOwner` (`examOwner`, `sheetOwner`); sheet pseudonyms → `crypto/stickerKey.ts` `sheetScopeKey`, `rosterShareKey`.
- Objection passes → started only from `sharing/ObjectionPasses` (Review → Objections, scanned exams).

## Digital grading step

- The step `/exam/[id]/grade` (#236, #368): route tabs `grade/mc` (`mcCheckHref`; the MC item is a view of it), `grade/exercises` (`gradingStartHref`), `grade/full` (`fullReviewStartHref`, Whole exams start page) and the full review (`?view=full`); one stats load through `grading/checkStats.svelte.ts` (`useCheckStats`, provided by `grade/+layout.svelte`); progress bars `verify/ReviewProgress`.
- AI suggestions have no list of their own (an open one counts as ungraded in the exercise pass; "Next ungraded" finds it); `/check*`, `/verify`, `/verify-item` only redirect; nothing the paper workflow also needs (publishing, objections) lives in this step.
- Grading runs only through `grading/GradingSession`: the full review (`?submissionId`/`?view=full`) and every exercise pass (#236, `docs/dev/grading_by_exercise.md`: `grading/ExercisePass` with a `scope` (`order`, `open` (null in an objection pass: no "Next ungraded"), `startId`, `unit`, `onDone`) and the row `GradingHeader` with `lead` = `grading/ExercisePassBar`, `next` = `grading/PassNextButton` (the AI review's "Confirm & next"), `note` = `grading/PassAgentNote`); student keys and Enter only in `GradingWorkspace`; never a second grading or confirm path.
- Pass orders, units, progress → `lib/grading/exercisePass.ts` (pure), data `exercisePassLoad.ts`; cropped scan → `lib/grading/exerciseCrop.ts` + `ExerciseFocus.crop` + `grading/ScanPage` (canvases keep their full size).
- Start pages → `grading/GradingStart` (`whole` for the Whole exams tab; every view walks every student in one exam-wide order `examOrder`, from the beginning or the first open one; the route tabs are the step's only navigation, never repeat them as a step row or buttons).

## Courses and roster

- Student data (names, LMS ids, e-mails) entered only on the exam's Students page or on a course page.
- Courses, persistent students, enrolments (#374) → only `repositories/rosterRepository.ts` and `lib/courses/` (`courseRoster.ts` with class-list adapter `asListRow`, so `StudentImport` `apply`, `StudentEditDialog` `save`/`create` and `StudentOrderMenu` `save` serve courses too; `docs/dev/courses.md`).
- Exam take-over and sync → `courses/examSync.ts` + `courses/ExamSyncDialog`.
- An exam's class comes only from a course (single students may still be added by hand): the Students page has no class-list import; its top strip holds `courses/ExamCoursePanel` (linked course with sync, or pick/create one; linked through `examRepository.saveCourseLink` + `courses/courseExamFields.ts`).
- Exam-only changes of course rows → `courses/examOverrides.ts` `markAllOverrides`; reset per field by `courses/OverrideReset` + `examSync.resetOverrides`.
- Rollover → `courses/rollover.ts` (also a course's shown years `courseYearsText`, span `courseSpan` and list section `courseSectionYear`, #408); deletion reminder → `courses/retentionReminder.ts`.
- Course details edits → only `courseRepository.update` (read-modify-write).
- Course pages → `components/courses/CoursePageFrame` (slim header: `PageHeader` `subtitleInline`; `fill` drops the bottom padding for a page that fills the screen); course tabs → `courses/CourseTabs` (the page's `actions` sit right of the tabs); course card on Courses and home → one `courses/CourseCard`.
- Where a course opens (its first shown tab) and its "Enter grade" link → `utils/links.ts` `courseStartHref`/`newGradeHref`; tab hrefs `courseGradesHref`, `courseSheetsHref`, `courseParticipationHref`, `courseSeatingHref`.
- Students page (`routes/exam/[id]/students`): import plan → `lib/students/classList.ts` `planImport` (written by the course through `StudentImport` `apply`); duplicates → `duplicateCandidates`; class-list numbers (#266) → `numberStudents`/`renumberStudents`/`moveStudent` and `students/StudentOrderMenu`.
- Time extensions → `lib/students/timeExtension.ts` (rounding, printed form); the exam's working time → `durationMinutes` + `printedDatum` (`utils/examLabel.ts`); `docs/dev/time_extensions.md`.
- Student table → `manual-grading/RosterManager` `listMode`; its rows (also the course roster's and manual grading's) → `students/StudentListTable` (shared columns, `extraHead`/`extraCells`/`rowActions` snippets, ↺ through `onResetOverride`).
- Single students → `StudentEditDialog` `createIn` + `newListedStudent`.
- Student merges, bulk edits, deletes → only `lib/students/classList.ts` (`mergeStudents`, `editWarnings`) and `students/StudentMergeDialog` (full preview, a choice for every field both entries fill, explicit "checked"), `StudentEditDialog` (the only student edit UI, one row or many; no inline row editing), `StudentDeleteDialog` (a delete that takes a scan along must say so).
- Class lists (Mebis CSV, pasted, Artemis) → `lib/lms/contacts.ts` (`Contact`, `matchContacts`) and pickers `lms/ClassListFile` (`mode`: file, or `paste` for a text box; `onText` hands over raw text, `texts` overrides labels) and `lms/ArtemisConnect`.
- Mebis and Artemis ids → only `mebisIdOf`/`artemisIdOf` (stored fields only, never the sticker's id, #284; matching a Mebis list also takes a DiRueLei sticker's prefixed id, `mebisStickerId`; never compare one kind with the other).
- Pasted name lists → `utils/rosterLines.ts`.
- Seat labels → `seatLabels` (longest first) / `seatLabel` (`utils/studentQr.ts`); the first label that fits an element → `utils/fitLabel.ts` (action).

## Gradebook, criterion sheets and participation

- Gradebook (#375, `docs/dev/gradebook.md`) → only `repositories/gradebookRepository.ts` and `lib/gradebook/`: conversion to the course scale only `scales.ts` `entryValue`; averages `averages.ts`; exam grades live `gradebookData.ts` `loadExamGrades`; writes `saveMark`/`saveScheme`; typed grades through one page-owned `markWriter.svelte.ts` `MarkWriter` (queue + Undo); New-grade defaults `newGradeItem`; typed input `scales.ts` `parseGradeInput`; generated item ids `itemIds.ts`; symbol renames and use `gradebookData.ts` `renameSymbols`/`symbolsInUse`; template on a scheme in use `schemes.ts` `applyTemplate`; a date's term and range `termOf`/`termRange` (pass `courseStartYear(course)`), term order `orderedTerms`, a course's span `courseYears` (#408); a school year from a date `utils/listSections.ts` `schoolYearOf` (ISO text: `schoolYearOfIso`), from text `parseSchoolYear`; a linked exam's category `examCategory` and the one ask `gradebook/ExamCategoryPrompt`.
- Gradebook visualisation (`docs/dev/gradebook.md` "Visualisation") → only the pure `gradebook/insights.ts` (`better` orientation, series, `trendOf`, `distribution`, `mostlyFilled`, `atRisk`, `quartileOf`, `sortRows`); every grade timeline → `gradebook/GradeLineChart` (`compact` sparkline); grade-step counts → `gradebook/GradeDistribution`; the grade table's rows, columns, sort and cell text → `gradebook/gradebookView.ts` (table and phone cards both read it); one mark → `gradebook/GradeMark`; a report grade or its suggestion → `gradebook/ReportGrade` (`reportSuggestion`); the development graph as a cell's fill → `gradebook/GradeCellFill` (`fillSegments`); a grade column's details → `gradebook/GradeItemPopover` (opened by `gradebook/GradeItemInfo`), its slim caption → `gradebook/GradeItemLabel`; an icon per grade item type → `gradebook/itemTypeIcons.ts`; the headline average with trend and distance → `gradebook/HeadlineAverage`; a sortable header → `scanning/SortHeaderCell` (`children` keeps a rich header; `inner` makes custom content the sort button, `after` sits beside it).
- Grade lists (free text, CSV, Mebis worksheet) → only `gradeImport.ts` + `components/gradebook/GradeImportDialog` and `MarkWriter.importMarks`.
- Grades page `routes/courses/[id]/grades` with `courses/CourseTabs` and `components/gradebook/*`: `GradeEntry` is the one class-list flow until a type gets its own (participation's take-over, with "take over all", lives in `GradeEntry` and the participation list's `FinalGradeSelect`, both through `lib/participation/suggestions.ts`; its note entry lives on the participation page); one cell in place → `GradeCellEditor`; new items → `NewGradeSheet` (method first, kinds as shortcuts); marks → `GradeValuePicker`.
- Unfinished sets of today's term, and whether a student is fully graded in a set or sheet use → only `gradebook/openSets.ts` `courseOpenSets`/`studentDone`/`gradeUnits` (also used by the home tasks).
- Home page blocks → `components/home/*` over `lib/home/homeData.ts`.
- Shared views grouped by fork network (#251, `docs/dev/exam_sharing.md`) → pure `sharing/forkNetwork.ts` (`mapNetwork`, `groupByNetwork`, `leadOf`) and `components/forks/ForkNetworkList` (`item` snippet per head/fork/last shared); used by the exercise library, criterion sheets and shared exams. Exam sharing (`docs/dev/exam_sharing.md`) → API `api/examSharing.ts`, share/update/unlink `exam/ExamShareFlow`, update `exam/ExamResyncFlow` (loads, then the library's `exercise-library/ResyncModal` `kind="exam"`), shared tab `dashboard/SharedExamList`, shared preview `grading/omrTemplatePrep.ts` `loadSharedExamCompileContext` + `latex/logo.ts` `sharedExamCompileLogo` (`ExamPreviewInput.resolveLogo`); share dialog `exercise-library/ShareExerciseModal` `kind`, questions `exercise-library/askToShare.ts` (`askToShareExam`, `askToShareAdded`), default `ShareDefaultCard` `kind`. Sharing UI of exercises and exams → `components/sharing/SharingButtons` (an own item's Share/Stop sharing, Update, Propose changes, Unlink), `sharing/SharingMenu` `kind` (header menu: share all, stop sharing all, pause), `sharing/SharingPauseBanner` (with Resume), the pause toggle `lib/sharing/sharingPause.ts` `toggleSharingPause`; the update dialog for both is `exercise-library/ResyncModal` `kind` (`ResyncSection` rows, `ExamResyncView`).
- Criterion sheets (#387, `docs/dev/criterion_sheets.md`) → only the pure `gradebook/rubrics.ts` (results, team copies, `rubricProgress`, validation; `DEFAULT_TEAM_MODE`), API `api/criterionSheets.ts`, editor `rubrics/RubricEditor` (full screen, each section a paper-like table `rubrics/RubricSectionTable`).
- Who is in a course today (`isActive`, `today`) → pure `courses/enrolment.ts` (re-exported by `courseRoster.ts`; the connector imports it).
- Sheet uses built anywhere (app or connector) → pure `gradebook/sheetUse.ts` (`newGradeItem`, `newRubricItems`, `resheetItems`, `withPlan`, `rubricEntryValue`); library changes into a use, its losses and weights per use → pure `gradebook/rubricDiff.ts` (`diffRubric`, `mergeRubric`, `resyncImpact`, `withRowWeights`), UI `sheetUse/ResyncPanel`, writes `MarkWriter.resheet`; AI suggestions on grades → `gradebook/agentGrades.ts`.
- API rows of courses, roster and gradebook ↔ records → pure `repositories/sealedMapping.ts` (`sealedApiWith`, `mapApiTo*`); the repositories add the current key id (`sealedApi`).
- The "AI" badge of an agent suggestion (score rows, closing remark, criterion results) → `grading/AgentBadge`.
- A course's sheet uses → `routes/courses/[id]/sheets` (the Criterion sheets tab, `courseSheetsHref`; `?use=<sheet>` from the library's "Use in course…"; New through `NewGradeSheet methods={["sheet"]}`). Each sheet use's own page → `routes/courses/[id]/sheets/[group]` (`sheetUseHref`; tabs `components/sheetUse/*`: `SheetTab`, `PlanTab`, `GradeTab` (writes via `MarkWriter.rubric`/`rubricTeam`; who is graded through `gradebook/RubricTargetList`, result and override through `gradebook/RubricResult`), `ResultsTab`, `SettingsTab` (`GradeItemDialog inline`), the one output menu `SheetOutputs`); never a sheet dialog on the grades page.
- Sheet tiles → `rubrics/SheetPicker`; PDFs → `gradebook/rubricPdf.ts` and `gradebook/schedulePdf.ts`.
- Team sign-up links (#434) → pure `gradebook/teamSignup.ts` (header, sanitisers, `applyTeams`, `claimDiff`), all I/O and crypto through `gradebook/teamSignupSync.ts`, sealing in `sharing/signupCrypto.ts` (reuses `shareCrypto` link, lookup and wrap); slips with other wording → `renderShareSlips` `texts`.
- What a group edit does to grades on a sheet use → pure `gradebook/teamRegrade.ts` (`planImpact`, `inheritWrites`, `gradedStudents`), applied by `MarkWriter.regroup`, confirmed in `sheetUse/RegradeWarning`.
- A sheet use's plan (groups, order, dates, topics) → only the pure `gradebook/sheetPlan.ts` and `gradebookData.ts` `saveSheetPlan`; library edits taken over only through `resheetItems`.
- The seating plan shown by default (chosen, active, else first) → `participation/seating.ts` `activeSeatingPlan`.
- Every group editor → `gradebook/PlanBoard` (`schedule` for a sheet use, `presentation` for the projector view `sheetUse/PlanProjector`, #430; parts `PlanCard`, `NewGroupCard`, `PlanPool`, `PlanChip`); drag and drop of new boards → `@dnd-kit/svelte` (`createDraggable`/`createDroppable` inside one `DragDropProvider`, as in `PlanBoard`), never HTML5 drag events; Artemis team files → only the pure `gradebook/artemisTeams.ts` and `gradebook/ArtemisExport` (logins stored as `artemisLogin`).
- Participation (#389, `docs/dev/participation.md`) → only `repositories/participationRepository.ts` and `lib/participation/`: `notes.ts` (suggestion and legal log), `seating.ts` (`applyRoom`, `sameGeometry`, `toggleCell`/`resize` on any grid, `freedStudents`, seat names `mergeSeatNames`, a student leaving or remapped `seatingWithout`/`remapSeating`), `rooms.ts` (pure: `roomUsage`, `lostSeats`, `matchRoom`; the `/rooms` calls in `roomsApi.ts`), `seatingSvg.ts` (export drawing; dialog `components/participation/SeatingExportDialog`), `RoomForm` (the one room form; `RoomEditor` is its Settings dialog), `periods.ts`, `suggestions.ts` (take-over values and changed cells), `notesExport.ts` `exportNotesCsv`, page-owned `noteWriter.svelte.ts` `NoteWriter`; member order through `courseRoster` `classOrder`.
- Participation UI `components/participation/*`: `LessonDateBar`, `ParticipationControls`, `ParticipationList`, `SeatingView` (`fit="screen"` inside `SeatingFullscreen`; without `statsOf` names only, for the Seating plan tab `routes/courses/[id]/seating`; browser fullscreen of a cover layer only through `utils/fullscreen.ts` `enterFullscreen`/`followFullscreen`), `SeatingEditor` `open()` (plans as a draft with Save/Cancel), `NameDialog` `open(name)` (rename or set one name), `RoomEditor` `open()` (a room's tables, with the usage and lost-seat warnings; also in `settings/RoomsCard`), `SeatGrid` (the editable grid; `mode="source"` with a `seat` snippet makes seats a drag source), `NoteSheet` (tap-first quick sheet), `StudentLog` `open(studentId)`, `MarkPicker` (the one symbol+grade chooser), `MarkChips`, `FinalGradeSelect` over `finalGrade.ts`; symbols through `gradebook/SchemeDialog` `focus="participation"`.

## Exam editor and previews

- Exam lists and overviews (home, `/exams`, anything that needs no LaTeX or exercises) → `services/examSync.ts` `loadExamOverview` (summaries + queued creations, local fallback with `failed`) over `examRepository.getSummaries` (`GET /exams/summaries`, mapped by `exam/examMapping.ts` `mapApiToExamSummary`, type `ExamSummary`); per-exam submission, graded and student counts and the average score → `exam/examCounts.ts` `loadResultCounts` (mode-aware) / `summaryCounts` (averages rounded only by `utils/examStats.ts` `roundAverage`); never one request per exam for a count (#414).
- The full local exam mirror → `services/examSync.ts` `scheduleExamMirror` (background, idle, changed rows only); `syncExamMirror` only in tests. One exam's mirror rows from a `GET /exams/{id}` already in flight → `refreshExamMirror` (readers wait through `loadLocalMcGroups`).
- Exam pages (#212): every step page's header → `exam/ExamPageHeader` (exam name, title, actions, Next; explanations as `hint`, long field hints as `Field` `info`); step list and statuses → `layout/examNavItems.ts` and `lib/exam/examProgress.ts`.
- Generated-unless-overridden values (exam title, printed course, the course row's subject, grade and class as `variant="field"`) → `exam/OverridableText` with `generatedExamTitle`/`examCourse` (`utils/examLabel.ts`, the only title and course builders).
- Dense forms → `Field compact` + `controlCompactClass`.
- Linked steps with their badges → `exam/ExamStepLinks` (`row` in the exam list, `stepper` on the Overview; labels wrap, never truncate).
- Compile card → `exam/ExamPreviewPanel` (toolbar and body become cells of the page's two-row grid from `xl`, root `xl:contents`; messages go into the toolbar's one status line, never alerts that push the page; `toolbar={false}` plus `bind:compile` lets another control compile, `extraPanes` adds PDFs).
- Every compiled-PDF viewer → `DualPdfPreview` (task sheet, solution, optional `extraPanes`).
- Exercise editor's drawn pages (#352) → `DualPdfPreview` `drawn` with `latex/DrawnPagesViewer` and `lib/latex/drawnPages.svelte.ts`, drawn by `lib/latex/engine/xdvRender/` (`PageRenderer`; anything it cannot draw exactly is `NotDrawable` and shows from the PDF), switched by `latex/PreviewModeSwitch`.
- Zoom overlay of both PDF viewers → `pdf/ZoomOverlay`; Ctrl+wheel zoom → `lib/pdf/wheelZoom.ts`.
- Clicks, typing and the editor's cursor on preview pages → `PdfEmbedViewer` `edit` (`latex/PageEditLayer`, passed per pane by `DualPdfPreview` `edit(paneId)`) with `latex/previewSync.svelte.ts` `PreviewSync` (marks, tooltip), `latex/clickToSource.ts` (`resolveClick`, `caretFor`, `selectionFor`) and the engine's glyph and character positions `latex/inlineEdit/glyphMap.ts` (#347; a result counts once its PDF is shown and maps positions to the text typed since through `latex/inlineEdit/textMap.ts`; page geometry only through `embedPdfPageLocator`; the code editor driven only through `LatexEditor` `setSelection` (`flash` after a page click)/`replaceSelection`/`runKey`; never draw provisional text, the live preview compiles at once).
- Every look option of an exam → Layout step's `exam/ExamLayoutSettings` (presets, cover, every page, print form, writing space; #272).
- Exam details inline on the Overview → `exam/ExamDetailsForm` (metadata only; `ExamMetadataEditor` `inline`, its dialog form is only `/exam/new`).
- Grading key → `stats/GradingKeyPanel`.
- Item order → `lib/exam/examItems.ts`.
- Hand-set ticks and choices (print plan and its ticks, MC check mode, bulk review marker) → only `lib/exam/examChecks.ts` + `examChecksService.saveExamChecks` (stored in `exams.step_checks`, never through `examRepository.save`; pass an updater, saves of one exam are queued and each builds on the previous one's checks).
- Exercise draft's MC answer key, validity and deduction → only the pure `exercise-library/exerciseDraft.ts` (the editor and the agent connector, #378).
- Exercise editor writes → only `exercise-library/exerciseEditorSave.ts` (`writeExercise`, `writeNewVersion`, `cascadeGroupMetadata`) and its session `exercise-library/editorSession.svelte.ts` `EditorSession` (preview `editorPreview.svelte.ts`; library flows `docs/dev/ui_shell.md`). While autosaving, resource files are committed with each save through `commit(…, { keepStaging: true })` when `stagedSignature` changed; files that did not upload throw `ResourceSyncError` (autosave shows the error and retries with the next edit, an explicit save reports them in the error dialog); the group cascade runs once per session when it ends (close, discard, leaving the page).
- Exam versions → `lib/exam/versions.ts`, `exam/VersionTabs`, `exam/PrintVersionsTable`, `students/AssignVersionsDialog`, `students/CreateRetakeDialog` (the only retake creator: Content, Students and Print open it; `versionAssign.retakeAssignments`), per-version export tiles `export/examExportOptions` (`docs/dev/exam_versions.md`).
- Exam documents → `lib/exam/examPreview.ts` (`prepareExamSources`), exercise documents `buildExerciseDocument`.

## Small helpers (#299, `docs/dev/helper_consolidation.md`)

- A new exam's default retention → `exam/retention.ts` `defaultRetentionUntil`.
- Hex and SHA-256 hex → `crypto/hex.ts`.
- Argon2id → `crypto/keyDerivation.ts` (`deriveArgon2Key`, worker per call; `prewarmArgon2()` on pages about to derive), one core `crypto/argon2Core.ts`.
- Downloads → `utils/download.ts` (`downloadBlob`).
- File names → `export/zip.ts` `slug`; every exam download's name → `export/fileName.ts` `examFileName` (#337; never build one by hand).
- Byte sizes → `utils/format.ts` `formatBytes`.
- Typed decimals → `utils/parseDecimal.ts` (strict).
- Uploaded text files (UTF-8, else Windows-1252) → `utils/decodeText.ts`.
- Browser storage → `utils/storage.ts`.
- Many reads, a few at a time → `utils/batches.ts` `mapInBatches` (parallel within a batch, batches in turn, rejects on the first failure; `studentRepository.getAll`, #414).
- Sharing identical concurrent GETs → nothing to add: `api/client.ts` already merges a GET with the same path, headers and options while it is in flight (every caller gets its own copy; never cached after it settles; never for other methods) (#414).
- When the session needs a refresh → `api/accessExpiry.ts` (`accessRefreshDue`, `refreshDue`).
- Work deferred until the page has loaded and is idle → `latex/preload.ts` `whenIdleAfterLoad` (load event, then `utils/idle.ts` `whenIdle`; returns a cancel).
- Dropped canvases freed → `utils/canvas.ts` `releaseCanvas`.
