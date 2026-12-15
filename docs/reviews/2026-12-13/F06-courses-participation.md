# F06 review: courses, participation, sheetUse, students, team signup page

Reviewer note: read-only. Line numbers refer to the working tree. Per-file references below use `src/` relative to `/home/user/Examance/frontend/`.

## Coverage

All non-test files of the slice were read fully (about 9,000 lines, 107 files):

- `src/lib/courses/*` (courseRoster 183, examSync 154, rollover 84, examOverrides 45, courseExamFields 40, retentionReminder 43, enrolment 13)
- `src/lib/students/classList.ts` 276, `timeExtension.ts` 46
- `src/lib/participation/*` (seating 274, notes 208, noteWriter.svelte 168, seatingSvg 142, suggestions 87, rooms 48, notesExport 23, finalGrade 31, periods 17, roomsApi 18)
- `src/lib/components/courses/*` (11), `components/students/*` (8), `components/participation/*` (21 incl. SeatingEditor 537, RoomForm 198, StudentLog 138, NoteSheet 141), `components/sheetUse/*` (11)
- `src/routes/courses/**` (+page 154, [id] 189, grades 448, participation 384, seating 110, sheets 192, sheets/[group] 249, 2 redirect loaders), `src/routes/teams/+page.svelte` 180
- Read beyond the slice because the focus items needed them: `lib/components/signup/TeamSignupForm.svelte`, `lib/api/teamSignups.ts`, `lib/gradebook/teamSignup.ts`, `lib/gradebook/teamSignupSync.ts`, `lib/sharing/signupCrypto.ts`, `lib/sharing/studentPage.ts`, `lib/lms/contacts.ts` (CSV), `components/lms/ClassListFile.svelte`, `utils/rosterLines.ts`, `analytics/csvExport.ts` (csvCell), `gdpr/rosterSubject.ts` (erase), `repositories/rosterRepository.ts` (getAll), `utils/writeQueue.svelte.ts`, backend `services/team_signups.py::submit`.

Not run: anything (no tests, no runtime). Findings marked PLAUSIBLE need a runtime check.

## Findings

### 1. HIGH · data loss / correctness · CONFIRMED
`src/lib/components/courses/CourseRoster.svelte:69-79` (`confirmed`): the "Delete" button on a course roster permanently erases (GDPR erase, trash included) every selected student instead of moving them to the trash.

```
if (kind === "remove") await removeFromCourse(list);
else if (kind === "delete" && !(await deleteStudents(...))) error = seatsLeft;
else for (const m of list) await eraseRosterStudent(m.student.id);
```
When `kind === "delete"` and `deleteStudents` succeeds (returns true), the `else if` condition is false, so control falls into the final `else` and runs `eraseRosterStudent` for the same students. `eraseRosterStudent` (`gdpr/rosterSubject.ts:198`) calls `rosterStudentRepository.delete(id, { permanent: true })`, deletes notes, strips teams and seats, `purgeLocalRosterStudent` (trash purge) and, in hybrid, `DELETE /roster/students/{id}?permanent=true`. The dialog text (`courses.roster.deleteMessage`) promises a trash restore. Scenario: teacher selects 5 students, clicks Delete, confirms; they are irrecoverably gone along with their participation notes, with an audit entry saying "GDPR Art. 17". Only the unlikely "seats not freed" path behaves as intended. `tests/courses.test.ts` covers `deleteStudents` but not this dispatcher.
Fix: three explicit branches (`if remove ... else if delete { if (!(await deleteStudents(...))) error = ... } else erase`); add a component or extracted-function regression test.

### 2. MEDIUM · correctness / data quality · CONFIRMED
`src/routes/courses/[id]/+page.svelte:196,330` and `src/lib/components/courses/RolloverDialog.svelte:322`, `src/lib/courses/rollover.ts:408-413`: rollover numbers the new class by repository order, not by the old class order. `members = membersOf(courseId, data)` returns enrolments in `getAll` order (Dexie primary-key order = random UUIDs, or server order), not `classOrder`. `RolloverDialog` filters `members` in that order and `applyRollover` assigns `classPosition` 1..n in it. `RolloverDialog`'s prop doc says "In the course order" and `docs/dev/courses.md` says "chosen students in order". Result: the new course's printed numbers (stickers) are effectively shuffled, and the picker list is unsorted. Fix: pass `classOrder(members)` (keeper: `courseRoster.ts:classOrder`, already used by the grades, participation and seating pages) or sort inside `applyRollover`.

### 3. MEDIUM · correctness / privacy (re-identification, merge) · CONFIRMED
`src/lib/courses/courseRoster.ts:89` (`newRosterStudent`) and `src/lib/students/classList.ts:55` (`listedStudent`): for students without an LMS id the sticker id is `stickerId(name)`, a deterministic MAC of the lower-cased name (`crypto/stickerKey.ts:43`). Two persistent students with the same name (homonyms; `addTypedStudent`, pasted lists) get an identical `stickerRaw`, hence the same personal key and the same per-exam pseudonym (`pseudonymFor(examId, raw)`). `applyExamSync` then saves both as one exam row (`studentRepository.save` upserts by pseudonym): the second overwrites the first, their scans and grades are conflated. `matchRows` also builds `bySticker` as a Map, so the second member loses its mapping. Because the raw value is minted once and stored, no determinism is needed for roster students. Fix: for `newRosterStudent` without an id mint a random component (e.g. `crypto.randomUUID()` slice) and warn on duplicate names (the dialog only warns, `StudentEditDialog` createNotices). Exam-only `newListedStudent` has the same property but is guarded by the duplicate-name warning.

### 4. MEDIUM · correctness / lost update · CONFIRMED (code), PLAUSIBLE (impact)
`src/lib/courses/examSync.ts:322-331` (`applyExamSync`): docs (`courses.md`, `time_extensions.md`) say updates are "merged onto the stored row"; the code saves `update.next`, a copy of the row read when the dialog opened (`ExamSyncDialog.onMount`), through `studentRepository.save`, which replaces the whole sealed record (`studentRepository.ts:109`). A scan ingest, a version assignment or another tab changing the same row while the preview is open is overwritten. Same pattern: `AssignVersionsDialog.svelte:251-253` saves `{ ...st, versionId }` from the list passed at `open()` and a `withPaper` set computed once (a scan arriving meanwhile gets its version overwritten, which is what the `withPaper` guard exists to prevent); `CreateRetakeDialog.create` correctly re-reads (`:116`) and is the model to copy. Fix: re-read each row by pseudonym just before saving and re-apply only the changed fields (`synced(fresh, member)`).

5. **medium** — Security/privacy finding, tracked in a private security advisory (A13).

6. **medium** — Security/privacy finding, tracked in a private security advisory (A13).

### 7. LOW-MEDIUM · correctness · CONFIRMED
`src/routes/teams/+page.svelte:105-140` with `backend/app/services/team_signups.py:322-325`: after a lost answer the page reuses the same submission id when the members are unchanged (`lastSubmission`). If the student edited topic or note in between, the server returns 204 for the stored id without comparing content, so the page shows "done" with the new topic while the old one was stored. Also `ERR_SIGNUP_FULL` (409, `submit` at server line 345) is not handled and shows the generic "failed" text with no explanation. Fix: key the reuse on members + topic + note; map `ERR_SIGNUP_FULL` to its own message.

### 8. LOW-MEDIUM · correctness · PLAUSIBLE
`src/lib/components/students/CreateRetakeDialog.svelte:88-97`: the local `examExercises`/`examMcGroups` transaction is committed before `api.patch('/exams/{id}')`. If the PATCH fails, `created` is not set; a retry calls `saveRetake` again against a local state that already holds the new version's links (`loadExamCompileContext` reads them), so a second retake version may be derived over the first or duplicate ids appear. Fix: patch first, then write local links, or set `created` after the local write and retry only the PATCH.

### 9. LOW-MEDIUM · UX / data · CONFIRMED
`src/lib/components/sheetUse/SignupPanel.svelte:92-102`: codes are registered on the server (`newSignupCodes`) before the PDF is rendered; if `renderShareSlips` or the download fails, the one-time codes are lost and counted in `codesLeft` with nobody holding them (they are never shown again). Fix: render first from locally generated codes, register after, or show the codes on failure.

### 10. LOW · correctness · CONFIRMED
`src/lib/components/sheetUse/SignupPanel.svelte:61`: `deadlineError` requires `deadline > today(UTC)`; editing the settings of a live link whose deadline is today (still valid) keeps Save disabled until the date is moved. It also mixes a UTC "today" with a local end-of-day (`:65`), so around midnight local time (UTC+x) the accepted range shifts by a day.

### 11. LOW · correctness · CONFIRMED
`src/lib/courses/courseRoster.ts:94-103`, `107-134`, `137-156`: multi-step roster writes (student then enrolment; many students then enrolments) are not atomic. `addTypedStudent` that fails at `enrol` leaves a persistent student in no course (it then counts as a "former student" candidate for the retention reminder after months); a failed `applyCourseImport` leaves a partial import and a retry of the same file mostly re-matches by name, but homonyms (finding 3) or repeated ids in the file duplicate. `RolloverDialog`: a failed `enrol` midway leaves the new course in place and the teacher's retry creates a second follow-up course (no `isNew` reuse). Accept or make the apply idempotent (stored `id` before writes, resume).

### 12. LOW · correctness · CONFIRMED
`src/lib/lms/contacts.ts:131` (`matchContacts`): `byId` is a Map keyed on `source:id`; a file with a repeated id keeps the last contact, the first stays in `left` and becomes a new student (`plan.add`), producing a duplicate. For homonyms, the single name candidate goes to whichever pending student comes first (arbitrary assignment of id and e-mail). `parseCsv`/`readCell` handle quotes, BOM and `;`/`,` correctly; no CSV-formula risk on import (values are only stored). No size limit on the imported file (own file; low).

### 13. LOW · correctness · PLAUSIBLE
`src/routes/courses/[id]/participation/+page.svelte:101`: `load(..., clear=false)` (reload after scheme save with renamed symbols) resets `lessonDate = today()`, so a teacher logging a past lesson loses the chosen date. `newPeriod` (`:148-166`) and `setFinal` write `data = { ...data, ... }` after an await from a stale `data`.

### 14. LOW · correctness · PLAUSIBLE
`src/lib/components/participation/StudentLog.svelte:444`: history list keyed by `v.at`; two versions with the same millisecond (an edit and its immediate Undo are both stamped by `nowIso()`) give a duplicate key, which throws in Svelte 5. Key by index plus `at`.

### 15. LOW · project rule · CONFIRMED
Module gating: `routes/courses/[id]/seating/+page.svelte`, `grades/+page.svelte` and `sheets/**` are hidden from the tabs by `courseTabsShown($moduleOn)`, but the routes themselves never check `$moduleOn("seating_plans" | "gradebook" | "criterion_sheets")`; a direct URL still renders the whole feature when a teacher switched the module off or an admin hid it. `CoursePageFrame` is the one place to gate (it already knows `active`).

### 16. LOW · reuse / quality · CONFIRMED
- `routes/courses/[id]/sheets/[group]/+page.svelte:250-254` re-implements `classOrder` inline (`courseRoster.ts:43`); use the keeper.
- `courseRoster.ts:29-31` has a mid-file `import` and a re-export of `enrolment.ts`; `retentionReminder.ts` imports `isActive`/`today` through `courseRoster` (pulls the repository graph into pure date code). Import from `./enrolment`.
- `routes/courses/+page.svelte:69` hard-codes 24 (`DEFAULT_REMINDER_MONTHS` exists in `retentionReminder.ts`); `homeData.ts` passes `reminderMonths` separately.
- `grades/+page.svelte`, `sheets/[group]/+page.svelte`, `CoursePageFrame.svelte:48`, `routes/courses/[id]/+page.svelte:243` hard-code `"/courses"` (a `coursesHref()` exists next to `courseHref`).
- `sheets/[group]/+page.svelte:312` shadows the outer `group` with `const group = newTrashGroup()`.
- `grades/+page.svelte` is 448 lines (OK); `SeatingEditor.svelte` 537 (OK, below 600).

### 17. LOW · perf · CONFIRMED
`StudentHistoryDialog.svelte:406-408` decrypts every exam student row of the account (`studentRepository.getAll`) and every exam to list one student's exams. Fine for hundreds, slow for thousands of rows; a `rosterStudentId` index on the server/local table would avoid it.

### 18. LOW · UX · CONFIRMED
- `SeatingEditor.svelte:142-174`: merely opening the editor can create rooms on the server (`linkRooms` -> `saveRoom`) and write the course (`persist`) before the teacher changes anything; the room names embed the course title in plaintext (title is plaintext anyway).
- `ExamSyncDialog.svelte:200`: all unscanned left students are pre-ticked for removal from the exam (to trash) by default; the scan check is taken at plan time only.
- `courseRoster.ts` `deleteStudents` frees seats after deleting; a restore does not seat them again (documented).
- `participation/suggestions.ts:431` `skipped` counts students without any suggestion as "skipped" in the take-over notice.

### Nits
- `rollover.ts:380` `nextTitle` bumps the first number anywhere in the title ("Kurs 2024 Mathe 10a" -> "Kurs 2025 ...").
- `examSync.ts:269` `value[f] || undefined` treats `classPosition` 0 as empty (positions start at 1, fine).
- `SeatingExportDialog` exports names without a `logExportAction` audit entry, unlike the notes CSV (`notesExport.ts`).
- Several comments are multi-line JSDoc where one line is the rule (e.g. SeatGrid header, SeatingView 115-119).

## Clean (checked, no defect found)
- Student data encryption: every roster write goes through `rosterRepository` (sealed codecs, hybrid vs server by `resultsAreLocal()`); no component in the slice writes students/enrolments/notes directly or sends names to the server. Time extension and large print stay in the sealed record and are not logged or exported beyond the class list and examtimer (`timeExtension.ts` is the single converter; rounding up to half minutes is correct).
- CSV export of the participation log (`csvBytes`) quotes every cell and neutralises formula starts; the seating SVG escapes all text (`escapeXml`) and uses only text/rect/line; no `{@html}` or `innerHTML` anywhere in the slice.
- Redirect loaders (`grades/+page.ts`, `grades/sheets/[group]/+page.ts`) only redirect inside the app with `encodeURIComponent`.
- NoteWriter: serialised queue, compare-and-set with re-read, tombstones/undo logic and freshness window are consistent; WriteQueue converts throws into `null`, which `NoteSheet.save` handles.
- Seating pure functions (`mergePlans`, `mergeSeatNames`, `applyRoom`, `remapSeats`, `seatingWithout`) preserve concurrent edits and drop only seats that are intended; `emptySeats` for rollover is correct.
- Course repository usage: all course edits use `courseRepository.update` read-modify-write (rollover archive, archive toggle, plan choice, form edit), so stale copies do not wipe sealed fields.
- Team sign-up crypto and plumbing: AAD-bound AES-GCM per part, HKDF per link, token only in the fragment, handles per link, serialised claim diffs, deletes only after the plan is stored, retries reuse the submission id.
- Load-race handling (`createLoadGuard`) is present on all course pages; `$effect.pre` loaders use `untrack` correctly; timers are cleared on destroy.
- Svelte 5 runes only; no legacy syntax found in the slice.
