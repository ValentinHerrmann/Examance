# Exam versions: A/B/C/D groups and retakes (issues #348, #339)

## Context

- **Retakes (#339).** Today a retake (Nachschrift) is a full separate exam, though only one or two students write it and it belongs to a main exam.
- **A/B groups (#348).** There is no way to write one exam in several variants against copying. The variants have the same structure and the same points per exercise.
- **Shared model.** Both become **versions inside one exam**, as you decided:
  - up to 4 groups `A`–`D`;
  - up to 9 retakes `N`, `N2`, `N3`, …; a label never changes once given, so the first retake stays `N`.
- **Per version:** its own exercises, MC groups and page breaks, and for retakes a date.
- **Shared on the exam:** header, grading key, layout, retention, students, results and statistics.
- **One upload for all versions.** Scans of every version go into one upload and are sorted by page code. Results show all versions together.
- **Shipping.** One PR. This page started as its plan and stays as the design reference.

## Decisions (from the Q&A)

| Topic | Decision |
|---|---|
| Model | Versions inside one exam, in a new table `exam_versions`. Every exam has at least one version. |
| Shared | Grading key, header, layout and retention date stay on the exam. Only the **date** can differ per version, for retakes. |
| Group rule | Editing is free. A structure check per position compares points and MC-group shape against version A. It warns in the content step and in the print step. Nothing is blocked. |
| New version starts with | For each slot, an **unused variant** of the same exercise with equal points (`exercise_group_id`). Without one, the slot keeps the same exercise. This applies to groups and retakes. |
| Printed label | Just the letter in the title line: "1. Schulaufgabe in Informatik – B" or "– N2". It is printed only when the exam has ≥ 2 versions, so single-version exams compile byte-identically. |
| Students | Assigning a version is optional (required for personalised copies once there are ≥ 2 versions) and lives in the sealed student payload. The **scanned page code decides** a paper's version. "Create retake" preselects the students without a paper. |
| Page codes | Required once an exam has ≥ 2 versions. Adding a version turns them on, and the Layout step locks the switch and explains why. |
| Results | Version tabs as filter, a fairness comparison per version and per position, and a version column (also in the CSV). |
| Limits | 4 groups and 9 retakes (`N`…`N9`). That keeps the page-code QR at version ≤ 2. |

## Data model

### Backend (migration `0079_exam_versions`)

- **New table `exam_versions`.** Columns:
  - `id` (uuid, chosen by the client and stable, like MC group ids);
  - `exam_id` (FK, `ON DELETE CASCADE`);
  - `kind` (`group` | `retake`);
  - `label` (`A`–`D`, `N`, `N2`…; unique per exam, never relabelled);
  - `order_index`;
  - `datum` (nullable; null = the exam's date);
  - `page_breaks` (JSON);
  - `created_at`.
  - The columns are plaintext, like the rest of the exam's layout metadata.
- **Backfill.** Each existing exam gets one `group` version `A`. `exams.page_breaks` moves into that row, and then the column is dropped.
- **`exam_exercises`.** Add `version_id` (FK, cascade). The primary key becomes `(version_id, exercise_id)`, and the `exam_id` index stays. One exercise can then sit in A and in B. `_dedupe_exercise_links` deduplicates per version.
- **`exam_mc_groups`.** Add `version_id` (FK, cascade).
- **`scan_submissions`.** Add `version_id` (FK to `exam_versions`, nullable, `SET NULL`), backfilled to A. A submission belongs to exactly one version.
- **`omr_template_pins`.** Add `version_id`. Make the unique key `(exam_id, version_id, layout_hash)`.
- **Score membership check** (`routers/exercise_scores.py:84-102`): the exercise must be linked to the **submission's version**.
- **`PATCH /exams/{id}`.** Takes `versions: [...]` as a wholesale replace, like `mc_groups`. `exercise_links` and `mc_groups` carry `version_id`. The server rejects:
  - a link to an unknown version;
  - more than 4 groups or 9 retakes;
  - fewer than one version.
  - Deleting a version that has submissions → `409 ERR_VERSION_HAS_RESULTS`.
- **`ExamResponse`.** Returns `versions`, plus `version_id` on links and groups. `page_breaks` disappears from the exam.
- **Page codes on.** `page_codes` is forced to `true` server-side when the exam has ≥ 2 versions.
- **Duplicate** (`routers/exams.py:337`) copies versions with new ids and remaps links, groups, page breaks and pins.
- **Trash.** Add `exam_versions` to `snapshot_exam` and `TABLE_ORDER` (`services/trash.py`) before links, groups and submissions.
- **Other places to update:** the archive server import and the audit log entry.
- **OpenAPI.** Regenerate `docs/openapi.json`.

### Frontend (Dexie version 16)

- **New store `examVersions`:** `id, examId, orderIndex`. The record is `ExamVersionRecord`, plaintext like `examMcGroups`.
- **`examExercises`.** Dexie cannot change a primary key in place. So version 16 drops the old table, and version 17 recreates it as `[examId+versionId+exerciseId], examId, versionId, …`. The upgrade re-reads the records from the server, or, in hybrid mode, carries them over in the upgrade callback with `versionId` set to A.
- **`examMcGroups` and submissions** gain `versionId`. Submissions get a `[examId+versionId]` index.
- **OMR templates.** `omrTemplates.id` becomes `omrTemplateKey(examId, versionId)` (a new helper). Version A keeps `examId`, so existing templates stay valid. The `examId` index stays.
- **Students.** `StudentRecord.versionId?` goes in the sealed payload. It is the planned assignment, not the truth.
- **Invariant, extended.** Any `examExercises` put that omits `versionId`, `mcGroupId` or `subIndex` corrupts the exam. Record it in `docs/dev/mc_model.md` and `frontend/CLAUDE.md`.
- **Delete `numVersions`.** It is a frontend leftover that the backend never sends. Remove it from the schema, the codec, `examRepository.ts:100`, `zipManifest.ts`, `archive/conflicts.ts` and `ExamSummary.svelte`. Reuse `dashboard.examList.versionsCount` for the real count.

## Work by area (reuse first)

1. **Version helpers** (`lib/exam/versions.ts`, new):
   - `versionsOf`, `defaultVersion`, `nextGroupLabel` / `nextRetakeLabel`;
   - `printedVersionLabel` (null for a single version, `N` for one retake);
   - `structureIssues(versionA, versionX)`, a per-position check of `maxPoints` and of the MC-group shape (member count and points);
   - `pickAlternateVariants(items, libraryGroups, usedIds)`, which builds on `groupExercises.ts` and `variantPoints`.
2. **Content step** (`routes/exam/[id]/content/+page.svelte`, 361 lines):
   - Version tabs `A | B | … | N | N2` sit in the page header, with a "+" menu: "Add group" and "Add retake". The new `exam/VersionTabs.svelte` is opened through the existing header slot.
   - The URL carries `?v=<label>`.
   - `buildExamLinkPayload()` and `writeExerciseLinks` emit all versions in one PATCH. That keeps one builder, with versions as its outer loop.
   - `ExamExercisePicker` and the MC staging work on the active version unchanged.
   - Version B and later show a `structureIssues` banner.
   - Renaming is not needed. Deleting a version is allowed only without results, with a confirmation dialog through the existing confirm modal.
   - Retakes show a date field (`datum` override) beside the tabs.
3. **LaTeX** (`lib/exam/examPreview.ts`, `omrTemplatePrep.ts:135`, and `backend/latex-assets/sty/Schulaufgabe.sty`):
   - `buildExamLatex`/`buildExerciseInputs` take a version: its items, page breaks and date.
   - A new `\Gruppe{B}` macro appends " – B" to the title line on the cover (`:354`) and in the running heads (`:379`, `:383`). It is emitted only when `printedVersionLabel` is not null.
   - `contentStamp` and the compile-cache keys include the version id. `computeOmrTemplateHash` is per version.
4. **Page codes** (`lib/exam/pageCodes.ts`):
   - Version A keeps `EXM1:<tag>:<page>`.
   - The other versions use `EXM1:<tag>-<label>:<page>[:<id>]`. The `-` cannot appear in hex.
   - `parsePageCode` returns `versionLabel`. Extend `tests/pageCodes.test.ts` with QR version ≤ 2 for `-N9` and the longest sticker ID.
5. **Layout step.** `ExamLayoutSettings` locks `page_codes` while there are ≥ 2 versions and shows a hint. `saveExamLayout` stays the only writer.
6. **Print step** (`routes/exam/[id]/print`):
   - Version tabs; each tab holds that version's student sheet, solution and booklet. The existing print jobs are reused per version.
   - **Personalised copies, order option** (stored in the print plan in `step_checks`, beside `solution`/`booklet`): either **one PDF** with all students in roster order, each in their own version (the stack runs A B A B …, as if there were one version), or **one PDF per version**.
   - Before printing, the step warns about `structureIssues`.
   - Personalised copies (`examCopies.ts`) use each student's assigned version. A student without a version **blocks** the copies, like shared sticker IDs do (`stickerIdIssues`), with a link to the Students step. Exams with one version need no assignment.
   - The extra sheet (`EXM1:X`) stays shared.
7. **Scan** (`scan/ingest.ts`):
   - `classifyCodes` matches the tag and then the version label, and sorts the booklet into that version. A tag for a foreign exam is still `foreign`.
   - `loadOmrTemplateCandidates` and `readWithTemplates` load the **detected version's** templates. Their rebuild runs per version.
   - The submission gets `versionId`.
   - A mismatch with the student's assigned version raises a warning, `versionMismatch`. The scan wins.
   - Verify (`/verify`) shows a version badge per booklet and lets the teacher change the version. That reruns detection with the other template.
8. **Grading:**
   - The grade page, `scoreBoxes.ts` positions and `/manual` `ScoreGrid` read **the submission's version's** exercises. A helper `exercisesForSubmission(versions, links, submission)` goes in `lib/exam/versions.ts`.
   - `ScoreGrid` groups rows per version, each group with its own header.
   - Totals and grades use the version's maximum and the shared `gradingKey` (`calculateGradeDetail`).
9. **Students step:**
   - An optional version column (a select) sits in the roster (`RosterManager`).
   - "Create retake" is an action on the Students step and in the content "+" menu. It preselects students without a submission in a group version, creates `N<k>` with alternate variants, and assigns those students.
   - The Examtimer export (`lib/export/examTimer.ts`) uses each student's version date.
10. **Results and analytics:**
    - `computeExamResults` (`analytics/examResults.ts`) and `calculateSubmissionPercentage` (`stats.ts:46`) compute per submission against its version's exercises.
    - The results page adds a version filter (All / A / B / N…), shown as version tabs,, a version column, the CSV column, and a fairness card. The card shows the average % per version and per position and flags large gaps. It reuses `VariantFairnessTable`'s styling and logic where it fits.
    - The analytics page treats the exam as one appearance. Exercises in several versions are compared through the existing variant grouping.
11. **Statistics snapshot** (`statisticsSnapshot.ts`): payload `v: 2`.
    - Exercises carry `versionIds`, rows carry `version` (the label), and the record carries `versions: [{id,label,kind}]`.
    - `snapshotRecords()` reads both v1 and v2. `remapSnapshot` remaps version ids.
    - Version labels are not personal data, but the record stays sealed.
12. **Export, archive and mover:**
    - `examExport.ts`/`zipManifest.ts` export one PDF set per version.
    - The `.examance` packer and unpacker and `archive/serverImport.ts` carry versions and `versionId` and remap them.
    - `resultsMover.ts` carries `versionId` on submissions.
    - `deleteLocalCascade` also clears `examVersions`.
    - GDPR erasure is unchanged, because it works per student.
13. **Overview, sidebar and list:**
    - `ExamSummary` shows "3 versions (A, B, N)" with each retake's date.
    - The exam list card gets a small version chip.
    - The sidebar needs no change, because versions are tabs inside the steps (content, print, results).
14. **Docs:**
    - `docs/dev/exam_versions.md`, and updates to `multi_sheet_exams.md` (page-code payload), `mc_model.md`, `statistics_snapshots.md` and `frontend/CLAUDE.md` (reuse map: `lib/exam/versions.ts`, `VersionTabs`).
    - The user guide (`docs/user/exams.md` and `docs/de/user/exams.md`) gets a section "Gruppen und Nachtermine" `{#versions}`, linked from the in-app help.
    - i18n keys go in de and en.

## Security and privacy notes

- **No change** to crypto, auth or retention keys. Pseudonyms stay per exam, and the AADs are unchanged, so a student keeps one identity across versions.
- **New plaintext on the server:** version labels, dates and the version of each submission. That is the same class as today's per-submission `exam_id` and layout metadata. In hybrid mode `versionId` stays local with the submissions. Read `docs/data_flow_and_security.md` before you start, and record this in the PR.

## Risks to watch

- The Dexie primary-key change is the riskiest step. Test the upgrade with a hybrid workspace that holds MC groups, because a lost `mcGroupId` dissolves groups.
- The page-code QR length for `-N9` combined with long Mebis/Artemis IDs.
- Every place that builds exam LaTeX must receive the version: preview, OMR template, print, export, `layoutSample` stays sample-only.
- The `exam/[id]/scan/+page.svelte` and grade pages are over 600 lines. Move any new flow into components; don't grow the pages.

## Verification (basic only, per standing instructions)

- `make lint`, `cd frontend && npx svelte-check --threshold error`, `npm run lint`, the OpenAPI drift check (regenerate `docs/openapi.json`), `make migrate` on a fresh DB and on a DB with existing exams, and `make sonar-check` before the push.
- `cd docs && npm run docs:build` for dead links.
- Manual smoke test on the preview stack, for a human:
  1. Create an exam and add B. Check that variants are swapped and that the check appears for unequal points.
  2. Print A and B, and check the title suffix.
  3. Scan a mixed stack in one upload, and check the sorting.
  4. Grade, then check the results filter and the fairness card.
  5. Create a retake from the absent students.
  6. Check that an old single-version exam compiles unchanged and keeps its page codes.
- Unit tests are not run (standing instruction). Add a regression or unit test for `pageCodes` parsing, `structureIssues` and the snapshot v1/v2 read.
