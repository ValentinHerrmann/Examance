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
  - Dropping a version that holds live submissions is a `409 ERR_VERSION_HAS_RESULTS`.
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
