# Courses and persistent students

Issue #374. User guide: [Courses and students](../user/courses.md). Prepares the grading system of issue #375 (oral, presentation, project and quiz grades), which will key grades on a persistent student and a course.

## Model

| Entity | Server table | Hybrid home | Plain | Sealed |
|---|---|---|---|---|
| Course | `courses` (always) | title row on the server, details in `db.courseDetails` | `id`, `title`, `archived_at` | `subject`, `schoolYear`, `grade`, `notes`, `predecessorId` (`details_*` columns, all-server only) |
| Persistent student | `roster_students` | `db.rosterStudents` | `id` | name, number, e-mail, Mebis/Artemis id, `stickerRaw`, `timeExtension`, `largePrint`, notes |
| Enrolment | `course_enrolments` (unique per course and student) | `db.courseEnrolments` | `id`, `course_id`, `student_id` | `classPosition`, `joinedOn`, `leftOn`, `leftNote` |
| Exam link | `exams.course_id` (`ON DELETE SET NULL`) | | | |
| Exam row link | | | | `StudentRecord.rosterStudentId` |

- The course title is the only plaintext about a course (the owner's decision: exams print it anyway). Everything about pupils follows the results mode like exam students (`resultsAreLocal()`, `stores/storagePolicy.ts`). An exam stays compilable without the course details: the printed class lives on the exam (`klasse`/`course`), filled from the title when the course is picked.
- Codecs: `COURSE_CODEC` (`courseDetails:v1:<id>`), `ROSTER_STUDENT_CODEC` (`rosterStudent:v1:<id>`), `ENROLMENT_CODEC` (`enrolment:v1:<id>:<course>:<student>`, so a payload copied onto another pair fails to open), in `crypto/recordCodec.ts`.
- `timeExtension` and `largePrint` are disadvantage compensation: sealed only, never a plain column, log or export without the teacher asking.
- `stickerRaw` is minted once (`formatStudentQr(name, lmsId || stickerId(name))`, `courses/courseRoster.ts` `newRosterStudent`) and passed to `listedStudent(examId, contact, minted)`, so every exam derives its pseudonym from the same raw value and the sticker and personal key stay the same across exams and renames. Pseudonyms stay per exam (issue #177).

## Code

- Server: `app/models/course.py`, `app/routers/courses.py` (`/courses`, `/roster/students`, `/roster/enrolments`), `services/courses.py` (`purge_server_roster`), `find_own_course` in `services/exam_queries.py`. Course create is create-only (409); students and enrolments are idempotent `PUT` upserts keyed by client ids; writes of sealed data carry the `server_results` gate, reads and deletes never do. Deletes go through the trash (`snapshot_course`, `snapshot_roster_student`, `snapshot_enrolment`); a course delete keeps the exams' link back as a fill. `roster_students` and `course_enrolments` are result tables for the restore gate. `?permanent=true` on a student is the GDPR erasure (`purge_roster_student`).
- Client: the only reader and writer is `repositories/rosterRepository.ts` (`courseRepository`, `rosterStudentRepository`, `enrolmentRepository`, plus `rosterServerReads`/`rosterServerWriters` for the mover). All course logic lives in `lib/courses/`:
  - `courseRoster.ts`: members, active/left, the class-list adapter `asListRow` (a member as a `StudentRecord` keyed by the student id), import, edits, leaving, removal. The exam's class-list tools (`students/classList.ts`: `planImport`, `numberStudents`, `moveStudent`, `renumberStudents`, `editWarnings`; `StudentImport` `apply`, `StudentEditDialog` `save`/`create`, `StudentOrderMenu` `save`) run on course rows unchanged; never fork them.
  - `examSync.ts`: `planExamSync` matches exam rows to members by `rosterStudentId`, then by sticker payload, then by unambiguous name; `applyExamSync` writes the ticked new rows, merges changed fields onto the stored row (a student save replaces the whole sealed record), resets chosen exam-only changes and deletes left students only when chosen and unscanned. Nothing runs without the preview dialog (`courses/ExamSyncDialog`).
  - `examOverrides.ts`: exam-only changes. A sync field (`SYNC_FIELDS`) changed on the exam's Students page for a linked row is added to the sealed `StudentRecord.examOverrides` (`markAllOverrides`, called by `StudentEditDialog`'s exam writer and `savePositions`); the sync keeps those fields and lists them under `plan.kept` with a reset row. Missing members are never remembered: the preview ticks them at the first take-over (no linked row yet) or when `joinedOn` is on or after the day of the exam's `createdAt`, otherwise unticked (probably removed from the exam on purpose).
  - `rollover.ts`: school year (1 August), next title and year, `applyRollover` (new course with `predecessorId`, chosen students in order, old course archived only when ticked).
  - `examSync.resetOverrides`: the table's ↺ beside an exam-only value (`components/courses/OverrideReset.svelte`) takes that field's course value (a course without numbers keeps the exam's number) and drops its mark.
  - `retentionReminder.ts`: `formerStudents` after `teachers.roster_reminder_months` (null = 24, `PUT /user/roster-reminder`); the Courses page offers the delete, nothing is deleted automatically.
- The class-list table of both pages is `components/students/StudentListTable.svelte` (also manual grading's roster); the exam's Students page keeps the course members for ↺ after the first use.
- UI: `routes/courses` (school-year sections through `sectionBySchoolYear`, `utils/listSections.ts`), `routes/courses/[id]` (panels in a row above the full-width table), `components/courses/*`; the course row of `exam/ExamMetadataEditor` (New exam and the Overview): `CoursePicker` first, then subject, grade, class and printed class as `OverridableText` `field` (custom when they differ from the linked course, reset takes the course value); the exam's Students page has no class-list import: its top strip holds `courses/ExamCoursePanel` (the linked course with the sync, which opens by itself while the list is empty or with `?sync=1`; without a course, pick or create one, linked through `examRepository.saveCourseLink` with `courseExamFields`) beside Timer, versions and retake; bulk import happens only on the course page, single students (exceptions such as a shared retake) are added with or without a course and rows with exam-only changes carry a badge; `settings/RosterReminderCard`.

## Storage modes, trash, backup, GDPR

- The mover (`services/resultsMover.ts` `moveRoster`) moves course details, students and enrolments as stored rows before the exams; `deleteOldCopy` clears the browser tables, and `POST /user/purge-server-student-data` also erases the server roster (`purge_server_roster`, course titles stay).
- Hybrid deletes go to the local trash (`LocalTrashRecord` kinds `course`, `roster_student`, `enrolment`, without `examId`); `restoreRoster` puts back missing rows, an enrolment only with its student.
- The workspace backup (`archive/packer.ts`) carries `courses`, `rosterStudents` and `courseEnrolments`; `archive/rosterImport.ts` writes them before the exams, keeps ids the account owns, mints new ids for foreign ones and rewrites `exam.courseId` and `rosterStudentId`. A single-exam backup carries only the link (kept when the importing account owns the course). The readable ZIP export holds no students and is unchanged.
- GDPR: `gdpr/rosterSubject.ts` (`exportRosterStudent`, `eraseRosterStudent`); exam rows are exported and erased per exam as before.
