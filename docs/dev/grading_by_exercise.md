# Grading by exercise

Issue #236. The step **Digital grading** (6A) holds everything that needs the scans and nothing the paper workflow also needs: the MC check (once its own step "Check automatic results", issue #368), the exercise passes and the full review. Publishing and objections stay in the Review step, shared with paper grading; objection passes start from its Objections tab. Besides the full review (one student after another, every exercise), the step runs **exercise passes**: one exercise (or one part) for every student, graded or not, with nothing of the other exercises in view. AI suggestions are reviewed in the same pass (there is no AI list any more), and objections can be answered the same way.

## Routes

`routes/exam/[id]/grade/+layout.svelte` provides the shared check load (`provideCheckStats`, the step badge's MC counts) and the route tabs, in workflow order:

| URL | View |
|---|---|
| `/grade/mc` (`mcCheckHref`) | tab **Check MC**: the MC check, unchanged from issue #368 (an item with `?submissionId&exerciseId&queue`) |
| `/grade/exercises` (`gradingStartHref`) | tab **By exercise**: `grading/GradingStart`, every exercise's progress with "Start with next ungraded submission" (while open) and "Start from beginning" (no step row: the route tabs are the only navigation) (`verify/ReviewProgress` with `rowExtra`) |
| `/grade/full` (`fullReviewStartHref`) | tab **Whole exams**: `grading/GradingStart whole`, one row (fully graded students, `PassData.wholeOpen`) with the same two buttons |
| `/grade?submissionId=…`, `/grade?view=full[&ungraded=1]` | the full review, `grading/GradingSession` without a scope |
| `/grade?exercise=<id>[&whole=1][&part=<key>][&objections=1][&start=<submissionId>][&ungraded=1]` | an exercise pass, `grading/ExercisePass` (`exercisePassHref`; part by part unless `whole`; `start` opens at that student, `ungraded` at the first open one, else the first) |
| `/grade` | the landing: MC tab while MC items are open, else By exercise |

The pass, the full review and the MC item have no tabs (their own back link). The full review's back link always goes to the Whole exams tab, wherever it was opened from: the full review belongs to Digital grading. `isGradeActivePath` treats only `/grade` with a view as the full-screen grading view. Old addresses redirect: `check`, `check/mc`, `verify`, `verify-item` to the MC tab (keeping the query), `check/ai` to By exercise or, for an item, its pass. The grade step's badge counts what is still open: MC items and AI suggestions (`mcStatus`) plus ungraded submissions (`examProgress`); a running MC sample check counts its remaining items. Held keys (`e.repeat`) never move or confirm.

## The pass

- **Order** (`lib/grading/exercisePass.ts`, pure): every grading view walks every student, graded or not, in one exam-wide order, `examOrder` (`examRank`, FNV-1a over exam and submission id): mixed, the same in every pass and the full review and after a reload; a view skips the students it does not show (another version) and keeps the rest of the order. `gradingPassOrder` returns that `order` plus the `open` students: an unconfirmed AI suggestion for the unit or the unit open (`unitNeedsGrading`; `unitOpen` is the rule of `buildGradingSheet`: a stored 0 is graded, a part needs its own value, a typed total grades its parts). The full review's open students are `studentNeedsGrading` (any non-MC exercise of their version), loaded through `openSubmissions` (`exercisePassLoad.ts`, `fullReviewWalk` for `GradingSession`); in the full review a failed read of the score rows only empties the open set (no "Next ungraded"), it never blocks the review. `objectionPassOrder` takes only the students with an unanswered objection for the unit (a sent or held reply text or a points change answers), oldest first.
- **Start and Next ungraded**: "Start from beginning" opens position 0, "Start with next ungraded submission" (`ungraded=1`) the first open one (`nextOpenIndex`). Next, Prev and ← → step through everyone; the header's "Next ungraded" (`GradingHeader onNextUngraded`) jumps to the next open student after the current one and is disabled when none follows (no wrap-around: leaving the last student ends the pass as before). `GradingSession` keeps the open set current after every save from the values just written (`updateOpen`), with no extra read.
- **Units** (`passUnits`): one unit per part (plus the rest when it carries points), the default, or with the switch "Part by part" off the whole exercise. MC questions have none.
- **Data** (`exercisePassLoad.ts` `loadPassData`): exam, every version's exercises, submissions and every score row in one read (`scoreRepository.getByExamId`), plus the objections overview. A failed read is an error state, never "everything graded".
- **Session**: `GradingSession` takes the pass as its `scope` (`order`, `open` (null in an objection pass, which then has no "Next ungraded"), `startId`, `unit`, `onDone`); the start student is resolved by id after the session's own submission read, so a submission missing there never shifts it. The stepper keeps only the unit's targets (`unitKeeps`, `TargetFilter` sees the part key), every student starts on the unit's first target, and leaving the unit's last target goes to the next student without the "switch student?" question. Saves are unchanged: every exercise of the student is written with its loaded value, so the hidden ones are never cleared.
- **Navigation**: one header row (`GradingHeader` with the pass's `lead`, `grading/ExercisePassBar`, and `next`, `grading/PassNextButton`): back link, exercise, parts switch (`ui/Switch`, another address), student chevrons and the main button; the row wraps rather than squeezing the student group. The AI reason sits on its own slim line under the row (`note`, `grading/PassAgentNote`), so it wraps instead of being cut. The stepper's chevrons are gone in a pass (`ExerciseStepper chevrons`); "Confirm and next" confirms and goes to the next student. `GradingWorkspace` takes ← / → (previous / next student, pass and full review) and Enter (confirm an open AI suggestion, pass only) outside fields and open dialogs, like the MC check.
- **End**: after the last student `ExercisePass` reloads the counts and offers the next unit with open students (`nextOpenUnit`, exam order, wrapping), the students still open in this one, or the overview, through `ui/HeroDialog`; the first two start at the first open student (`ungraded`).

## What a pass hides

The workspace gets the `unit`: `GradingHeader` drops the grade badge and counts the pass's students, `ScoreCard` shows only the unit's exercise and no `GradeSummaryCard` or closing remark, `buildScoreBoxValues` fills only the unit's boxes (`only`, no Σ or grade) and the viewer draws no MC stamps.

## The crop

`lib/grading/exerciseCrop.ts` `cropBands` turns the unit's areas from `exerciseRegions.ts` into one entry per scan page: `band` (the area plus `CROP_PADDING_PT`, 10 mm, possibly across pages), `writing` (writing pages owned by no area, header or points table, and scan pages beyond the template: extra sheets, pages scanned twice) or `hidden`. Writing pages are folded behind one bar (`ScanPage`, "Extra writing space (n pages)") until opened; `ExerciseFocus.writingOpen` closes them again for every new scan, and `cropShown` keeps closed ones out of the page indicator, Fit and `follow`. The bar opens on pointer up, since the scan stack cancels touches (no click on iPad). `ExerciseFocus.crop` maps the bands to canvas pixels through the page homography (`templateTopToCanvasY`) and `grading/ScanPage` shows the band by clipping and shifting the full-size canvases, so stroke coordinates, pointer mapping, undo and the annotation layer never change. The toolbar's focus switch turns the crop off (whole pages, dimmed as in issue #235). Without a usable region map (no score boxes, a scan short of pages) whole pages show with a notice (`noticeWholePages`). In a pass, the mark guard offers only the unit's targets; a mark on a writing page goes to the active target unasked.

## Objections by exercise

`sharing/ObjectionPasses` on the Review step's Objections tab (scanned exams only: `digitalGrading !== false` and a scan) lists the exercises with unanswered objections from `loadPassData` + `passProgress` and opens their passes; an objection pass's back link and end dialog return there (`reviewsHref`). Paper exams see the tab unchanged.

## Sample solution

Issue #237. The toolbox's Solution button (`AnnotationToolbar`) toggles `gradingStore.solutionShown`, remembered per browser under `grading_solution_shown`. It opens `grading/SolutionPanel` in the rail of `GradingWorkspace`, right after the toolbox, so solution and scan form two columns:

- **Side:** the controls' side, the owner's choice, so the writing hand's side stays free.
- **Size:** the rail's full height. The width is set by dragging the edge facing the scan (`utils/resizeDrag.ts`, also arrow keys). The workspace keeps it as a share of the room beside the toolbox (`grading_solution_split`, default 40 % solution, 60 % scan; `lib/grading/solutionLayout.ts` keeps the solution at least 240 px and the scan at least 320 px). The solution is scaled to the column's width.
- **Scores (`cardMode` in `GradingWorkspace`):** from `md` an exercise pass has no score card at all (`header`): `GradingHeader score` holds an `ExerciseStepper` with the active part's field and arrows, and the header's `note` adds the `ReviewReplyBar` for an objection. The full review keeps the card in the rail (`rail`), and while the solution is open renders it as `ScoreCard strip` in `SolutionPanel top` (`strip`): one row of summary and field, its chevron opens the full list inside the strip (at most half the column) without touching the stored fold preference. Phones always keep the sheet. The rail lets pointers through (`pointer-events-none`, its parts `auto`).
- **Fit:** the width joins `railInset`, and the page is fitted again when the panel opens, closes or a resize ends. A padding change alone does not refit the viewer.
- **Phones:** a short strip above the scan.

It shows the pass's exercise (`unit.exerciseId`) or the full review's active target, looked up in the student's version of the exercises.

`lib/grading/solutionPreview.svelte.ts` compiles only the Lösung (`compileExercisePreview` with `angabe: false`):

- **Bare document:** built without scan aids (`buildExerciseDocument` `bare`: `ohnemarken,ohneecke`). Corner markers and the cut corner would otherwise defeat the trim.
- **Cache slot:** the exercise's own `solution` slot (aux seeded from `loesung`), so it never evicts the editor's Lösung.
- **Trim:** `renderPdfContent` (`pdf/renderPages.ts`: `inkBounds`, `keptBands`) cuts each page to its ink and shortens empty stretches over 12 mm, the answer space a solution leaves free, to 6 mm.
- **Memory:** images are kept per exercise and body for the session, and a later exercise wins over a compile still running.

`codeWithheld` exercises show "no solution".

## Held objection replies

Reply texts typed in the review dialog are held in the submission's sealed `GradingReviewRecord` (`drafts`, in `REVIEW_CODEC`'s sealed fields; storage follows the account's mode like the record) by `reviewService.holdDraft` (1.5 s debounce, flushed on a student switch and when the page closes). A record created only for drafts has no items, so the reply still records the first points. `showReview` brings them back as drafts; a sent reply stores the record without them. In a pass (`ReviewDialog held`) "Send reply" waits until every objected item of the student has a reply text, so a student gets one republish and one mail; the full review keeps the partial reply.

## Grading input and saving (#233)

- Pointer routing goes only through `components/grading/pointerInput.ts` (pen and mouse draw; a finger draws only until the device has shown a pen, then it pans and pinches; the flag is owned only by `stores/penInput.ts`, reset in Settings → Pen input; a touch never pans while the pen draws) and `components/grading/strokeInput.ts` (pointer capture, a live stroke committed to `gradingStore` once on pointer up, redraws batched per frame).
- Never write the store per pointer move: every grading subscriber and the all-pages OMR redraw rerun on it.
- The grade page saves itself (`createAutosave`, 3 s) and flushes before a student switch or leaving; grading saves send no scan (`omitScan`).
- Loading (issue #414): the session reads the submission list without scans or annotation layers; each student's layer comes with `getById(…, { scan: false })` when they open (the row then names that layer's IV for the save's compare-and-set), the scan as raw bytes through `getScan`, and the next student's scan is fetched ahead (`ScanPrefetch`, one held, decrypted only when shown; server mode only).
- Outside the scan stack, palm taps near pen use are swallowed only by `components/grading/palmGuard.ts` on the grade page root, which also turns off text selection and the iOS callout once a pen was seen (mouse-only devices keep selecting) and blocks `selectstart` page-wide around pen contact (a pen silent for `PEN_STALE_MS` no longer counts).
- The scan stack cancels its touch events (`ownTouches`), since Safari's Apple Pencil gestures otherwise cancel strokes; never make those listeners passive (#321; Safari has no palm rejection of its own).
- Scratch-out (#330, account switch `gradingScratchOut`) is decided only in `StrokeInput.commitLive()` through `isScratchOut`/`scratchOutStrokes` (`ScanCanvasViewer.ts`); a recognised scribble is never kept as ink.
- Annotation undo/redo goes only through `grading/strokeHistory.ts` and `components/grading/annotationUndo.ts`: one entry per gesture (`StrokeInput` `checkpoint`), Clear and undo steps through the viewer's `clearAnnotations`/`undo`/`redo`, history reset on every submission load; Clear has no confirm dialog because Undo restores it.
