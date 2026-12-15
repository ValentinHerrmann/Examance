# F05 review: gradebook / criterion sheets / rubrics (frontend)

## Coverage
All 67 non-test files of the slice read completely (about 8,780 lines).

lib/gradebook/ (21 files, 3,650 lines): agentGrades 29, artemisTeams 121, averages 49, examGrades 44, gradeImport 200, gradebookData 278, gradebookView 274, insights 194, itemDetail 13, itemIds 17, itemTypeIcons 14, markWriter.svelte 238, openSets 84, rubricDiff 318, rubricEdit 177, rubricPdf 468, rubricPrint 91, rubrics 203, scales 166, schedulePdf 61, schemes 243, sheetMarkdown 122, sheetPlan 214, sheetUse 71, teamRegrade 93, teamSignup 107, teamSignupSync 203, teams 48.

components/gradebook/ (38 files): ArtemisExport 47, ExamCategoryPrompt 58, GradeCellEditor 128, GradeCellFill 33, GradeDistribution 32, GradeEntry 219, GradeImportDialog 238, GradeItemDialog 294, GradeItemInfo 18, GradeItemLabel 29, GradeItemPopover 60, GradeLineChart 86, GradeMark 61, GradeValuePicker 158, Gradebook 56, GradebookCard 100, GradebookCards 62, GradebookClassCard 66, GradebookClassRow 78, GradebookHead 90, GradebookRowSummary 88, GradebookTable 126, HeadlineAverage 56, InlineFrame 18, NewGradeSheet 220, NewGroupCard 29, ParticipationTakeOver 37, PlanBoard 287, PlanCard 108, PlanChip 73, PlanPool 84, ReportGrade 54, RubricResult 85, RubricRowInput 79, RubricTargetList 89, SchemeDialog 379, StudentInsight 123, TeamImportPreview 46.

components/rubrics/ (4 files): RubricEditor 147, RubricSectionTable 259, SheetMarkdown 34, SheetPicker 45. routes/rubrics/+page.svelte 259.

Cross-checked outside the slice (read only): gradebookRepository (sealing and ERR_GRADE_ENTRY_EXISTS), bridge/tools/rubrics.ts, modules.ts, gradingKey presets.

## Findings

### 1. MEDIUM · correctness/data consistency · PLAUSIBLE
`lib/gradebook/markWriter.svelte.ts:114-120` (`markTeam`). Team grades are saved one by one with `gradeEntryRepository.save` and `#remember` runs only after the loop.
- Failure: if save k of n throws (offline, 5xx), the first k-1 grades are stored but `entries` and `stored` do not know them. The teacher retries. `teamEntries` mints new ids for those members (it sees no `current`). The repository then answers `ERR_GRADE_ENTRY_EXISTS` (unique per item and student; gradebookRepository.ts:115). `markTeam` has no `saveMark`-style move-onto-stored fallback, so the retry fails every time until a reload, and the table shows the team members without grades that are stored.
- Fix: route each copy through `#apply`/`saveMark` (which already handles the conflict and remembers each write), or call `#remember` per saved entry as `regroup` does.

### 2. MEDIUM · correctness/lost update · PLAUSIBLE
`components/gradebook/GradeItemDialog.svelte:126-143`. The save re-reads the latest `item` as `base`, but then overwrites `date`, `maxPoints`, `gradingKey`, `termId` and `scale` from the draft taken at mount (`start`, via untrack).
- Failure (inline mode on a sheet use): the teacher plans presentation days in the plan tab (`saveSheetPlan` sets the column's `date` via `columnDate`) or adjusts row weights (`withRowWeights` recomputes `maxPoints`). They then press Save in the settings form. The stale draft date and the stale `maxPoints` (the field is hidden for sheet items but still held in `draft.maxPoints`) are written back. The percentage-to-grade conversion of every raw sheet grade then uses the wrong maximum.
- Fix: for `fromSheet` items take `maxPoints`, `gradingKey` and `scale` from `base`. For `date`, only write it when the form's date field changed.

### 3. MEDIUM · correctness/lost update · CONFIRMED (client side)
`components/rubrics/RubricEditor.svelte:33` with `lib/api/criterionSheets.ts:64`. `updateCriterionSheet` sends the whole content without `expected_updated_at`. The agent bridge sends it (`bridge/tools/rubrics.ts:109`), so the server supports the optimistic check.
- Failure: with the editor open, or a second tab, an agent edit or another tab's edit is silently overwritten by the next autosave of the stale buffer.
- Fix: send `expected_updated_at` from the last saved `updatedAt` and, on 409, reload or prompt.

### 4. LOW-MEDIUM · correctness (Svelte keyed each) · CONFIRMED mechanism
`components/rubrics/RubricSectionTable.svelte:128,189` key `{#each levels as level (level)}` by the level value. `RubricEditor.setLevels` (l.66-73) writes any parsed list into `content.levels` before validation, so duplicates are possible while typing (e.g. editing "0,1,2,3" into "0,1,2,1"); `validateRubric` only blocks the save.
- Failure: Svelte throws `each_key_duplicate` in dev and corrupts the DOM mapping in prod.
- Fix: key by index, as `RubricRowInput` already does, or only push valid, strictly increasing levels into `content`.

### 5. LOW-MEDIUM · data loss · CONFIRMED
`lib/gradebook/teamSignupSync.ts:258-268`. A submission whose open or sanitize fails (`.catch(() => null)`, `sanitizeTeam` null) is dropped, then deleted on the server with `deleteSignupSubmission`.
- Failure: a transient crypto error, or a malformed or forged submission, loses the students' sign-up with no notice.
- Fix: delete only submissions that were applied or deliberately skipped. Report or keep the undecodable ones.
- Related: `saveSheetPlan(items, …)` writes from the `use.items` snapshot taken at call time. A plan edit in another tab is overwritten (small window; the `serial` chain only covers sign-up calls).

### 6. LOW · correctness/inconsistency · CONFIRMED
`components/gradebook/StudentInsight.svelte:317-319` decides "at risk" and the quartile from the whole-year overall average. The table and cards use `row.headline` (`headlineAverage`, `gradebookView.ts:60`): the latest term when the scheme has no year average, e.g. the Oberstufe template.
- Failure: the same student is flagged in the table but not in the panel, or vice versa.
- Fix: reuse `headlineAverage`, or `row.headline` from the view.

### 7. LOW · data model · CONFIRMED
`lib/gradebook/schemes.ts:223-234`. `newCategoryId` and `newTermId` pick `c<length+1>`, `t<length+1>`. After deleting a category or term and adding a new one, the id can be reused (categories `[c1,c2]` → delete c2 → `c2` again).
- Failure: items that still carry the old `categoryId` or `termId` silently attach to the new, unrelated category or term and shift averages. Deleting a category in `SchemeDialog` also silently moves its items to the default category, with no warning.
- Fix: use `crypto.randomUUID()` ids, or a never-reused counter.

### 8. LOW · input validation · CONFIRMED
- `schemeInvalid` (`schemes.ts:237`) does not range-check symbol values or participation thresholds. A symbol value of 0 or 17 on the grades scale, or a risk threshold of any size, is accepted. `entryValue` then yields averages outside 1–6.
- `RubricSectionTable.svelte:75` and `rubrics.ts:67-69` allow negative or zero row weights in grades mode. `weights<=0` returns null, but mixed signs give values outside 1–6. `validateRubric` never checks weights or factors; only the paper-view path (`onWeight`) enforces `n>=0` for weights.
- Fix: validate in `schemeInvalid` and `validateRubric`.

### 9. LOW · UX/data loss · CONFIRMED
`RubricEditor.svelte:30-42`. Autosave silently skips an invalid sheet, and `close()` flushes and closes.
- Failure: the edits made since the last valid state vanish without a prompt. The inline problem text is the only warning.
- Fix: confirm on close while `problem` or `nameMissing` is set.

### 10. LOW · correctness · CONFIRMED
`components/gradebook/GradeImportDialog.svelte` (picks) with `gradeImport.ts:355-357`. The duplicate-claim guard in `matchRows` applies to automatic matches only (`!m.picked`). The teacher can hand-pick the same student for two open rows, and both are written in sequence, so the later row silently overwrites the earlier one.
- Fix: mark double picks as conflicts, or reject them.

### 11. LOW · correctness · CONFIRMED
`lib/gradebook/examGrades.ts:256`. A student with several graded rows in one exam (re-sit, duplicate submission) is overwritten by the last row in iteration order, with no flag.

### 12. LOW · correctness · PLAUSIBLE
`routes/rubrics/+page.svelte:49,58`. `refresh()` reads `sharingOn` once, after `awaitSessionReady`. If the capabilities store is not loaded yet, `shared` stays `[]` although the tab appears later, and the shared list reads as empty until a manual reload.
- Fix: make the shared load react to `sharingOn`.

### 13. LOW · rune/UX · PLAUSIBLE
`components/gradebook/GradeValuePicker.svelte:299-311`. `shownValue` is set optimistically, and the `$effect.pre` resync runs only when the `value` prop changes. After a failed write (`writer.mark` returns null) the prop is unchanged, so the picker keeps highlighting the new value. `GradeCellEditor` shows the failure text, but `GradeEntry` list and cards show nothing.

### 14. LOW · rule/semantics · PLAUSIBLE
`markWriter.svelte.ts:84` (`saveNote`): the mark has no `agent` key, so `saveMark` runs `teacherTouched`. Editing only the note of an unconfirmed AI suggestion marks it teacher-edited, so the agent is blocked from it afterwards. Probably intended, but it is not documented.

15. **low** — Security/privacy finding, tracked in a private security advisory (A14).

16. **low** — Security/privacy finding, tracked in a private security advisory (A10).

### 17. LOW · performance · PLAUSIBLE
- `gradebookData.ts:86`: `loadExamGrades` loads the full results of every exam of the course in parallel. With many exams of a big class, memory spikes. A concurrency limit of 2–3 would help.
- `GradebookTable.svelte:198` and `GradebookCard.svelte:89`: `studentSeries` (a filter and sort of the timeline) runs per student on every render. `describeCell`, `fillSegments` and `view.columns.map(valueOf)` are also recomputed per row. Compute `timeline` once.
- `StudentInsight.svelte:301-316` recomputes every student's averages for every scope whenever `valueOf` changes. It runs only while the dialog is open.

### 18. Quality and rule nits
- Duplicates. The mean exists four times: `insights.ts:45 mean`, `gradebookView.ts:110 meanOf`, `averages.ts:212 itemAverage` (the same maths), `StudentInsight.svelte:285 mean`; keeper: `meanOf`. Deep JSON copies: `sheetUse.ts:125 plainCopy` and `rubricDiff.ts:34 copy`; keeper: one shared helper. Value formatting: `gradebookView.valueFormatter`, `StudentInsight.formatValue` and `ReportGrade.show`.
- Dead export: `agentGrades.hasUnconfirmedAgentEntries` has no caller anywhere, tests included.
- `rubricPrint.ts:291-292` has two stacked JSDoc blocks. The first describes `filledSheets` but sits above `sheetStudents`.
- `gradebookData.ts:235`: `const stored` in the catch shadows the `stored` parameter.
- Hard-coded paths `/exams` (`NewGradeSheet.svelte:196`) and `/rubrics` (`SheetPicker.svelte:224`) instead of the link helpers in `utils/links`.
- `PlanBoard.svelte:190`: `rem` is read once at init and is stale after a font-size change.
- `gradebookData.ts:35 isoFromDatum` does not validate day and month ("31.02.2026" becomes an invalid ISO date).
- `examGrades.ts:238,249`: `keyScale` and `parseFloat(row.grade)` assume dot-decimal numeric grade labels. A custom key such as "1,5" would parse as 1. The presets are integers, so this is only a custom-key risk.
- `rubrics.ts:87-90`: multi-line JSDoc where the rules ask for one line (a list, so arguably allowed).
- `GradeItemLabel`/`GradeEntry`: `toLocaleDateString` (already known).

## Clean
- **Encryption and storage mode.** The slice never touches storage directly. Items and grades go only through `gradeItemRepository`/`gradeEntryRepository`, which seal with `encryptGradeItem`/`encryptGradeEntry` (codec with AAD bound to id, item, student) and follow the account's mode (hybrid: IndexedDB; all-server: sealed rows). `MarkWriter`, `saveMark`, `saveScheme`, `finishScaleConversion`, `saveSheetPlan` and `ExamCategoryPrompt` all write through the repositories with the session key. The only student-linked plaintext leaving the browser is the team sign-up header: student display names, sealed with the per-link content key (the key sits in the share link) and published on purpose (#434, `teamSignupSync.headerFor`). The class-link handles are HMACs. Artemis logins are saved through `rosterStudentRepository`. Criterion sheets (library) hold no student data. `decryptFailed` records are never re-encrypted (`agentEntryBlocked`, `withoutTeamMember`, `renameSymbols`, `saveMark` via `assertEncryptable`).
- **Grade maths.** `pointsToGrade`/`gradeToPoints`/`convertMark` were checked at the edges (15 points to 1, 0 to 6, 6+ clamps, no 1+, no 6-, point 1 to 5-, point 3 to 5+). The weighted category, term and year averages skip null values, give zero-weight or unweighted items 0 or 1 weight as designed, and drop a category without grades from the overall average. Raw points use the item's maximum (null at zero maximum). `reportSuggestion` at x.50/x.51–x.55/x.56 and for points (x.5 up) is correct. Provisional exam grades and unconfirmed AI entries are excluded from averages, open sets and printed sheets. Scale-change conversion is resumable and idempotent (`convertFrom` mark plus per-entry `convertedTo`).
- **PDF and markdown.** `rubricPdf`/`schedulePdf` draw text with pdf-lib `drawText`: no interpretation, no injection surface. Student names go through the unicode font or `safe`. Page-break loops always make progress (`cutAt` forced advance after a fresh page). `sheetMarkdown` yields runs only. `SheetMarkdown.svelte` has no `{@html}`, no `innerHTML`, no SVG injection anywhere in the slice. All user text is interpolated as text or attributes.
- **Authorisation.** No new endpoints in the slice. `/rubrics` is guarded by `modulesForPath` (criterion_sheets). Course UI is gated through `$moduleOn` (`GradeItemDialog` participation, `rubrics` page courses, `methods` filter). Sharing switches read `capabilitiesStore`, not hard-coded lists. Filled-sheet export is audit-logged (`downloadRubricPdf` with `audit`). The Artemis export is audit-logged.
- **Runes.** No legacy syntax found. Records and collections that reach repositories are `$state.raw`. `$effect.pre` blocks sit at the end of their scripts and use `untrack`. Timers are cleared (`GradeEntry` `onDestroy`). Object URLs are not used in the slice (downloads via `downloadBlob`). No file exceeds 600 lines (max `SchemeDialog` 379).
- **Team logic.** `teamTargets`, `teamEntries`, `teamCells` and `planImpact` never overwrite a member's own grade. The empty-name case in `PlanBoard` is guarded (`nextName()`). Sign-up: handles are validated with a hex regexp and text lengths are capped, so forged submissions are bounded. The claim diff is serialised (`serial`).
