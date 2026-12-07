# Pre-release review handoff (0.9.3 → next) — TEMPORARY, delete before merge

Branch `claude/confident-franklin-w70ot4`. Pre-release review of everything since tag `0.9.3`: 7 parallel review agents, then 7 parallel fix agents. This commit is a **work-in-progress snapshot** taken while the fix agents were still running. Some fixes are partial, and nothing has been linted or type-checked yet.

## Owner decisions (from the grilling)
- Scope: release diff plus a whole-codebase security sweep. Fix **every** confirmed finding. Close issues that are solved and fix the small ones.
- Symbol rename (A14/B6): **remap stored values.** On save, rewrite the grades and notes that use the old text. Block deleting a symbol that is still in use. Validate that names are non-empty and unique.
- Exam category for linked exams (A3): **ask on first link.** Preselect the major category only when testart is Schulaufgabe.
- Grade import (A4): **the name must agree** with the class-list number, otherwise the row stays unmatched. Show a preview of the matched pairs and offer a "don't import" option per column.
- #199: closed as not planned (now intended behaviour). Done.
- No issue was found already solved. Leave #353/#354 (device-only), #241, #315, #377 (L/ops) and #391 (needs a repro) open.

## Snapshot status per fix group
Changed files at snapshot time, partial unless noted:
- **Fix 6 (workspace/GDPR/backend):** E1 started (`lib/db/workspace.ts`, `db.ts`, `resultsMover.ts`, test `tests/workspaceForeignHybrid.test.ts`). E2, E3, E5, E6, E7 and E8 are probably not done yet.
- **Fix 3 (criterion sheets/seating):** B1 (`rubricPdf.ts`, `tests/rubricPdf.test.ts`), B10 (`sheetPlan.ts`, test) and B3 (`GradeTab.svelte`) started. B4, B7, B8, B9, B11, F5, E4, F1, F4 and the participation/courses header layout are still open.
- **Fix 7 (issues/export layout):** #273 (`exam/[id]/export/+page.svelte`, `ui/ExpandableCard.svelte`), #355 (playwright bump, `e2e/tsconfig.json` removed, `tsconfig.json`, `ci_and_audit.md`, `scripts/sonar-check.sh`, `e2e/layout.spec.ts`) and the de workflow trash link are done or started. #364 (stale functional e2e tests), dashboard row alignment and the `state_proxy_equality_mismatch` console warning are open.
- **Fix 1 (gradebook logic):** A1, A2, A3, A10, A11, A14, A15, A17, B2. No edits were visible at snapshot time.
- **Fix 2 (gradebook UI/home):** A4–A9, A12, A13, A16 + table layout, A18, A19, A20, B5, F3, home layout. No edits were visible.
- **Fix 4 (scans):** C1–C7 + scan page phone layout. No edits were visible.
- **Fix 5 (grading canvas):** D1–D9, F2 (split ScanCanvasViewer). No edits were visible.

## Findings (verify each before fixing; file:line on origin/main)
### Critical / data loss
- E1 `frontend/src/lib/db/workspace.ts:76` `localResultCount` ignores courseDetails, rosterStudents, courseEnrolments, gradeItems, gradeEntries and participationNotes. A foreign sign-in then wipes the hybrid gradebook and notes without asking. VERIFIED.
- C1 An upload in its saving phase overwrites a merge, straighten, rearrange or assign done meanwhile (`lib/scan/ingest.ts:630`, `bookletAssembly.ts:36`, scan `+page.svelte`). Disable the list actions while processing, and re-read the scan before writing.
- C2 Straighten can go to the offline queue (`lib/scan/scanActions.ts:337`, rearrange `:225`). Pass `noQueue`.
- E2 GDPR roster erasure aborts for a hybrid account without `server_results` (`lib/gdpr/rosterSubject.ts:195`). Use ungated deletes on the old copy, and run the local purge and audit entry regardless.
- E3 Restoring a stripped course answers 403 (`backend/app/services/trash.py:861,728`). Build the table list only from non-empty lists.
### Gradebook
- A1 A scale change does not convert criterion-sheet cells (`gradebookData.ts:143`).
- A2 `withScale` does not convert custom symbols or thresholds (`schemes.ts:74`).
- A3 The default category ignores testart (`schemes.ts:141`).
- A4 Import: the number beats the name (`gradeImport.ts:158`).
- A5 No skip-column option (`GradeImportDialog.svelte:83`).
- A6 A partial import failure loses the undos and duplicates columns on retry.
- A7 `GradeCellEditor` hides failed writes.
- A8 A tendency tap acts on a stale value (`GradeValuePicker.svelte:44`).
- A9 The card-mode timer loses a note being typed (`GradeEntry.svelte:81,189`).
- A10 Hybrid allows duplicate entries per (item, student), which breaks the mover (`resultsMover.ts:284`).
- A11 `loadGradebook` can recurse forever (`gradebookData.ts:63`).
- A12 Home lists objections only for the 4 newest exams (`homeData.ts:150`).
- A13 Home swallows roster read errors (`homeData.ts:137`).
- A14/B6 Renaming a symbol orphans grades and notes (`SchemeDialog.svelte:218`).
- A15 Switching template wipes custom symbols, participation and terms.
- A16 The grade table header is not sticky. Layout: names sit bottom-aligned (needs `align-middle`), the name column is too wide on desktop, and the class-average border is uneven (`GradebookTable.svelte:139-182`).
- A17 A team "✕" writes empty entries (`teams.ts:16`).
- A18 The "year" scope goes stale.
- A19 An archived course is writable via `?grade=`.
- A20 Windows-1252 CSVs break umlaut matching in the shared class-list reader.
### Criterion sheets / participation
- B1 Rows in `rubricPdf.ts:163` overflow the page bottom.
- B2 Team grading writes to deleted or departed members (`markWriter.svelte.ts:129`, `teams.ts:103`).
- B3 Group print includes absent members (`sheetUse/GradeTab.svelte:111,143,166`).
- B4 `GradeItemDialog` saves a stale schedule and teams (`:43`).
- B5 The tendency buttons do nothing on criterion rows (`RubricRowInput.svelte:60`).
- B7 Students who left or were removed keep their seats.
- B8 `SeatingEditor` saves every plan from a stale copy (`:69`).
- B9 The Undo toast is outside the cover modal's focus trap.
- B10 The Artemis team import drops solo slots (`sheetPlan.ts:121`).
- B11 `seatLabel` can give two seats the same label (`utils/studentQr.ts:35`).
### Scans
- C3 `mergePlan` fills by position instead of page number (`pageArrangement.ts:107`).
- C4 The ID-x cleanup race can delete a student permanently (scan `+page.svelte:481`).
- C5 A straighten cannot be undone. Add "restore as scanned" if it stays contained.
- C6 The straighten button shows on graded scans in server mode (`ScannedSubmissionsTable.svelte:88`). Use `hasAnnotations`.
- C7 A merge clears a graded target's total (`scanActions.ts:416`).
- Layout: scan page controls on phone.
### Grading canvas
- D1 `endDrag` on pointercancel, blur or discard opens the text editor (`strokeInput.ts`).
- D2 A press inside any mark's box drags instead of placing a stamp. Use `DRAG_SLOP`.
- D3 A dragged stamp keeps its old exerciseId.
- D4 Moving an AI mark confirms it silently.
- D5 `TextMarkInput` rewrites fontPx because the size does not match.
- D6 Undo uses a stale `before` snapshot.
- D7 The hover ghost goes stale after scroll or zoom.
- D8 `cursor: none` is set without a ghost.
- D9 A layout template resets fontSize (`lib/exam/layoutPresets.ts:15`).
- F2 Move code out of `ScanCanvasViewer.svelte` (640 lines) to get it under 600.
### Security/docs nits
- E4 The criterion-sheet PDF print and Artemis export are not audit-logged.
- E5 `docs/data_flow_and_security.md:308` describes note erasure wrongly.
- E6 `tilted_pages` has no upper bound (`schemas/submission.py:27`).
- E7 `account_export` lacks criterion sheets.
- E8 The downgrades of 0082/0083/0085 leave trash rows behind.
### Frontend misc
- F1 Orphaned i18n keys: gradebook.takeOver.points/.unreadable, rubrics.sharingOff, rubrics.actions.preview.
- F3 The grades page `finalItem` load has no guard (`courses/[id]/grades/+page.svelte:289`).
- F4 `longPress` `swallowUntil` is not reset (`utils/longPress.ts:68`).
- F5 The `RubricSectionTable` grow fallback does not re-fit.
- Layout: participation and courses headers on phone, home rows/cards, dashboard row alignment, export tab (#273).

## Next steps
1. Diff each file listed above against origin/main, then finish or redo each group's open findings.
2. Rules: regression test per bug fix (written, not run), i18n in de and en, user docs in de and en.
3. `make lint`, `cd frontend && npx svelte-check --threshold error`, eslint, the OpenAPI drift check, `make sonar-check`.
4. Delete this file, then open a PR with a user-facing title and `Fixes #273, #355, #364`.
5. Layout screenshots: a scratch Playwright spec that reuses `e2e/helpers/seed.ts` (`seedWorkspace(page, { course: true })` and `mainRoutes`) with the mocked backend. Set `launchOptions.executablePath` to `/opt/pw-browsers/chromium`.
