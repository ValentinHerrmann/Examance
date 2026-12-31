# Exam versions: A/B groups and retakes (issues #339, #348)

One exam can be printed in several **versions**:

- up to four groups `A`–`D`, against copying from the neighbour's paper (#348);
- up to nine retakes `N`, `N2` … `N9` for the students who missed the exam (#339). A label is never reused or relabelled while its version exists, so the first retake stays `N`.

Before this, a retake was a full separate exam although only one or two students wrote it.

**What is shared and what is per version.** Header, layout, grading key, retention date, students, results and the statistics record stay on the exam. Each version has its own exercises, MC groups and page breaks. A retake can also have its own date.

The user guide section is [Groups and retakes](../user/exams#versions).

## Data model

### Server

- **`exam_versions`.** Columns:
  - `id`: chosen by the client and kept, like MC group ids;
  - `exam_id`;
  - `kind`: `group` | `retake`;
  - `label`: unique per exam;
  - `order_index`;
  - `datum`: null prints the exam's date;
  - `page_breaks`;
  - `created_at`.
- **Migration `0079_exam_versions`.** It backfilled version `A` for every exam and moved `exams.page_breaks` into it.
- **Classification.** All version columns are plaintext layout metadata, the same class as the rest of the exam's header.
- **`exam_exercises`.**
  - The primary key is `(version_id, exercise_id)`: one exercise may sit in several versions.
  - `exam_id` stays, with its own index, for per-exam reads.
- **`exam_mc_groups.version_id`.** Not null, cascades with its version.
- **`scan_submissions.version_id`.**
  - Nullable and `SET NULL`.
  - It is the version the scanned page codes named.
  - A submission write may name only a version of its own exam (422).
- **`PATCH /exams/{id}`.**
  - `versions` replaces the list (`services/exam_versions.replace_versions`).
  - It refuses fewer than one version, more than four groups or nine retakes, a label that does not fit its kind, and an unknown `version_id` on a link or group (400).
  - Dropping a version that holds submissions (live, soft-deleted or in the trash; one without a version counts for the first) is a `409 ERR_VERSION_HAS_RESULTS` (`versions_with_results`, shared with exam resync). Relabelling (a swap A↔B too) parks the changed labels first, since `uq_exam_versions_label` is checked per row.
  - A dropped version, its links and MC groups go to the trash (`snapshot_exam_links(kept_versions=…)`).
- **Older clients.**
  - A link or group without `version_id` belongs to the first version.
  - `page_breaks` on the exam body is that version's.
- **Page codes.** With two or more versions `page_codes` is forced on (`apply_page_code_rule`).
- **Duplicate** copies the versions with fresh ids and remaps links, groups and breaks.
- **Trash and export.** The trash snapshot of an exam includes its versions (`TABLE_ORDER`), and the account export lists them.
- **Score check (deliberately unchanged).** The score write accepts an exercise linked to the exam in *any* version. Moving a submission to another version on the verify page must not turn its stored scores into refused writes.
- **OMR pins (deliberately unchanged).** `omr_template_pins` did not change: the layout hash already differs per version, and the pin's sealed payload names its version (`OmrTemplatePayload.versionLabel`).

### Browser

- **`ExamRecord.versions`** is mapped from the API and sealed with the rest of the exam (`dbEncryption` `EXAM` codec). There is no separate `examVersions` table: everything that holds an exam holds its versions.
- **Older copies.** A local copy sealed before versions has `pageBreaks` instead; `versionsOf` reads it as one version A with those breaks.
- **Dexie v16/v17.** These recreate `examExercises` with the key `[examId+versionId+exerciseId]`. The table is only a mirror of the server's links (exams always live on the server), so v17 starts it empty and the next exam load or `examSync` fills it.
- **Invariant.** A put that omits `versionId`, `mcGroupId` or `subIndex` corrupts the exam's structure. Merge onto the stored record (`docs/dev/mc_model.md`).
- **Links list an exercise once per version.** `loadExamExercisesEncrypted`, the exam response's `exercises`, `ExamLoadTarget.allExercises` and a context's `allExercises` repeat an exercise that sits in several versions. Never render them in a keyed `{#each}` (`each_key_duplicate`, a 500): split with `splitByVersion` / `exercisesOfVersion`, or dedupe with `uniqueExercises`. A row without a version (an older archive) is stored with `versionId: ""`, the default version; `undefined` is no valid key.
- **e2e coverage.** The fake API (`src/lib/demo/memoryApi.ts`) knows versions, and `layout.spec.ts` opens every exam step of an A/B exam that shares an exercise.
- **`SubmissionRecord.versionId`** is plaintext, like the server column. In hybrid mode it stays in this browser with the results.
- **`StudentRecord.versionId`** is the planned version, sealed in the student payload. The scanned page codes decide in the end.
- **Removed field.** The unused `numVersions` is gone. `contentStamp` keeps a constant `1` in its slot, so older print stamps stay valid.

## One helper module

`lib/exam/versions.ts` is the only place that picks, labels, binds and compares versions:

- `versionsOf`, `defaultVersion`, `findVersion`;
- `versionIdOf`: a missing or unknown id means the default version;
- `exercisesOfVersion`, `mcGroupsOfVersion`, `exercisesForSubmission`, `uniqueExercises`;
- `newVersion`, `nextGroupLabel` / `nextRetakeLabel`;
- `versionShape` / `structureIssues`, `pickAlternateVariants`, `remapVersions`.

**Binding.** `bindVersion(exam, versionId)` returns a copy of the exam printed as that version. The copy carries:

- `boundVersionId`;
- `versionLabel`: the title suffix, null with a single version;
- `versionDatum`;
- `pageBreaks`.

Never save a bound copy; `mapExamRecordToApi` sends none of these fields.

**Builders that read the bound exam.** The LaTeX builders, the OMR template, the pins and the compile cache all read the bound exam:

- `loadExamCompileContext(examId, key, versionId?)` returns a bound context: the version's exercises and MC groups, plus `allExercises` / `allMcGroups`. `bindContext` rebinds it to another version.
- `examCacheId` keeps the exam id for version A, so compiled PDFs from before versions stay cached, and appends `:<label>` for the others.
- `omrTemplateKey` keys the stored OMR template the same way.

`lib/exam/versionContent.ts` holds the Exam step's per-version content:

- `splitByVersion`;
- `deriveVersion`: a new version starts from the shown one, with an unused variant of equal points per exercise where the library has one;
- `buildExamLinkPayload`: the single builder of versions, MC groups and links for every version.

## Printing

- **Title suffix.** `Schulaufgabe.sty` has `\Gruppe{B}`, which appends " – B" to the title line on the cover and in the running heads. The builders emit it only while the exam has two or more versions, so a single-version exam compiles byte-identically.
- **Retake date.** A retake's own date replaces the exam's in `\Datum`.
- **Page codes** (`lib/exam/pageCodes.ts`):
  - Version A keeps `EXM1:<tag8>:<page>[:<id>]`.
  - The other versions print `EXM1:<tag6>-<label>:<page>[:<id>]`. The tag is shortened to six hex characters, so the label costs no QR version: personalised codes stay at version 2 with level Q (`tests/pageCodes.test.ts`).
  - `codeMatchesExam` matches both forms.
  - A hyphen never occurs in a hex tag, so the two forms cannot be confused.
- **Layout step.** It locks the page-code switch while there are several versions.

## Scanning and MC check

- **Version of a paper.** The first page code of a paper decides its version (`lib/scan/scanVersions.ts`); a code without a label is version A.
- **Mixed papers.** When a student's pages name two versions, the paper keeps the first and the ingest warns (`mixedVersions`). The other pages go to the end of the scan without being read for MC; a scanned page is never dropped.
- **Planned version.** A paper that differs from the student's planned `versionId` gets a `versionMismatch` warning, and the scan wins.
- **Joining scans.** New pages only fill an earlier scan of the same version.
- **Stored version.** The submission stores `versionId` only when the exam has several versions and a code was read.
- **Templates per version.** `versionCandidatesLoader` (`grading/omrTemplatePins.ts`) loads each version's pins and current layout once, on its first scanned page.
- **MC check.** It shows a version badge per paper and lets the teacher move a paper to another version (`components/verify/SubmissionVersionSelect`, `grading/mcRerun.ts` `changeSubmissionVersion`). The scan is read again with that version's layout *before* `versionId` is saved, so a failed re-read leaves the paper unchanged. Only unchecked detections of questions the new version does not have go to the trash (one group, `staleDetection`). Checked answers and hand-typed scores stay: totals and the statistics snapshot count only the paper's own version's exercises, and moving the paper back makes them count again.

## Printing per version

- **Print step.** No tabs: `exam/PrintVersionsTable`, one slim row per version in the left column above the plan (so the preview keeps the right column), lists every version with its students, task sheet and solution status (`examSheetStatus`, read from the compile cache, as icons), an icon **Compile** (compiles exactly that version, then shows it) and an icon **Show** (puts the version in the preview, `?v=<label>`). The preview has two views (`view` on the page): **version** shows only the shown version's compiled task sheet (and its solution when printed), never a print file; **files** (set by `PrintPlan`'s `onShowFiles` when it makes files) shows the made print files: personalised copies in the chosen order, or, with stickers, `combineVersions` puts every printed version's sheet once into one PDF (imposed for a booklet Examance arranges; keyed by the content stamp and the printed versions). **Compile all** compiles only versions that are not current (`versionsToCompile`, `lib/exam/versionCompile.ts`); the plan's button does the same and then makes the files.
- **Nothing compiles implicitly.** Opening the step, showing a version and making copies never compile: personalised copies and the per-version downloads of the task sheet and solution jobs take only current PDFs (`versionSheet` → `getCurrentExamVariant`) and ask to compile a version that is not.
- **Saving layout.** The layout is saved only through `unbindVersion` (`lib/exam/versionPrint.ts`), so a bound copy is never stored.
- **Personalised copies.** Each student gets their planned version. Students without one block the copies while the exam has several versions.
- **Copies order** (`step_checks` print plan `copiesOrder`): one PDF in roster order (A B A B …) or one PDF per version.
- **Pins.** Copies pin every version their students write.
- **Content stamp.** `contentStamp` always covers every version's exercises and, with several versions, every version's date and breaks. Callers pass `allExercises`.

## Grading and results

- **Grading a paper.** A paper is graded against its own version's exercises (`exercisesForSubmission`) and that version's maximum, with the shared grading key. The grade page loads score boxes per version.
- **Paper grading.** It shows one grid per version (`grading/manualVersionGroups.ts`): a student goes under their submission's version, else their planned one, else the default.
- **Results.** `computeExamResults` scores per version (`maxPointsByVersion`), and the CSV gets a "Version" column only with several versions.
- **Results tab.** It filters by version (`VersionTabs` with `allId`) and shows `stats/VersionFairnessCard` (`lib/analytics/versionFairness.ts`): the average % per version and position, flagged at 15 points or more.
- **Statistics snapshot.** It has payload version 2 (`docs/dev/statistics_snapshots.md`), and readers accept 1 and 2.

## Students and archives

- **Students step.** The planned version is set through `StudentEditDialog` (a column only with several versions) or for many students at once through **Assign versions** (`components/students/AssignVersionsDialog`, `lib/exam/versionAssign.ts` `versionSequence`): alternating in list order, in blocks or randomly (even split), for students without a version or everyone; students with a paper keep the version the scan decided. **Create retake** (`components/students/CreateRetakeDialog`, #405) is the only retake creator, opened from the Content, Students and Print steps. It preselects students without a paper, derives the next retake from the default version and assigns the chosen ones; on the exam's first retake every other student without a planned version is set to the default version (`retakeAssignments`; later retakes leave unplanned students for Assign versions), because papers cannot be re-assigned later and unplanned students block personalised copies.
- **Export.** With several versions the raw export (`examExportOptions`, keys `version:<id>`) offers one tile per version; the LaTeX and PDF parts cover the ticked ones (none ticked: all), so a retake can be exported alone; graded PDFs, summary and grades always cover every version.
- **Exports and archives.** The raw ZIP holds one PDF set per version. The manifest carries `versions`, and an older manifest's `pageBreaks` becomes version A's. Archive imports mint fresh version ids and remap links, groups, submissions and breaks.

## Known gaps

- **Examtimer.** The export carries no per-student date, so a retake's own date does not reach it.
- **Shared print ticks.** The ticks of the exam and solution jobs are shared across versions.
- **Pinned-layout note.** The note on the MC check page compares against the default version only.
- **Unknown labels.** An unknown label on a page code (a deleted version) falls back to the default version.
- **Older clients.** An older client treats a version-2 statistics record as unreadable.

## Structure check

`structureIssues` compares a version with the first one, position by position:

- the number of positions;
- the points of each position;
- the member points of an MC block.

It is a warning on the Exam and Print steps. Nothing is blocked, because the teacher decides whether a group may differ.

## Security and privacy

- **Unchanged.** Crypto, auth, retention, pseudonyms and AADs did not change. Pseudonyms stay per exam, so a student keeps one identity whichever version they write.
- **New plaintext on the server:** version labels and kinds, retake dates and page breaks per version, and the version of each submission. That is the same class as the exam's header and layout fields and a submission's `exam_id`.
- **Not personal.** None of it names or describes a person; which student wrote which version is visible only together with the sealed student records.

## Frontend notes

- Structure warnings are shown through `exam/VersionStructureNotice` (fed by `structureIssues`).
