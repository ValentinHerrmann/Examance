# Gradebook

Issue #375. User guide: [Gradebook](../user/gradebook.md). Builds on [courses and persistent students](courses.md) (issue #374): every grade is keyed on a persistent student and a course. This issue lays the structure and one shared entry flow; each grade type (oral participation, presentation, project, quiz) gets its own entry flow in a follow-up issue.

## Model

| Entity | Server | Hybrid home | Plain | Sealed |
|---|---|---|---|---|
| Grading scheme | inside `courses.details_*` | `db.courseDetails` | | `CourseRecord.gradingScheme`: scale (`grades` 1–6 or `points15`), tendencies, symbols with values, categories with weights and the exam default, terms (start `MM-DD`), year average |
| Grade item | `grade_items` | `db.gradeItems` | `id`, `course_id` | title, type, custom type, category, date, term, scale, max points and grading key (raw points), weight, teams, `examId`, excluded |
| Grade | `grade_entries` (unique per item and student) | `db.gradeEntries` | `id`, `item_id`, `student_id` | value, symbol, note, `fromTeam` |

- Codecs in `crypto/recordCodec.ts`: the scheme rides in `COURSE_CODEC`; `GRADE_ITEM_CODEC` (`gradeItem:v1:<id>:<course>`) and `GRADE_ENTRY_CODEC` (`gradeEntry:v1:<id>:<item>:<student>`), so a payload copied onto another row fails to open.
- Item types: `oral`, `presentation`, `project`, `quiz`, `abfrage`, `practical`, `other` (custom name) are typed by the teacher; `exam` and `final` are generated:
  - **Exam items** hold only the gradebook settings of a linked exam (category, weight, term, excluded). Their id is `examItemId(course, exam)` (`gradebook/itemIds.ts`, a SHA-256-derived UUID), so it is the same in every tab and stays generated until the settings change. Grades are never copied: `loadExamGrades` computes them live from the exam's results and grading key (`loadResults`, `examGrades.ts`), keyed by the exam rows' sealed `rosterStudentId`; provisional results show but do not count; graded rows without a link are counted as `unlinked`. An exam key with a grade above 6 is read as points (`keyScale`).
  - **Final items** (`finalItemId(course, term)`) hold the teacher's own report grade per term; they never enter an average.
- Teams (`GradeTeam`, sealed on the item): a team grade is copied to members by `teams.ts` `teamEntries` with `fromTeam`; a member's own grade (no `fromTeam`) is never overwritten. GDPR erasure removes the student from every team.

## Code

- Server: `app/models/gradebook.py`, `app/routers/gradebook.py` (`/gradebook/items`, `/gradebook/entries`, optional `?course_id=`), migration `0082_gradebook`. Upserts by client id through `services/sealed_rows.upsert_sealed` (shared with the roster router), writes gated by `server_results`, reads and deletes never. Deletes go through the trash (`snapshot_grade_item` with its grades, `snapshot_grade_entry`); a course delete and a student delete capture their grades too (the foreign keys cascade). Both tables are result tables for the restore gate; `purge_server_roster` erases them together with the teacher's roster and gradebook trash entries (`purge_roster_trash`). A student's erasure (`purge_roster_student`) drops their own entries and strips their rows out of trashed courses and grade items, which stay restorable for the others.
- Client: the only reader and writer is `repositories/gradebookRepository.ts` (`gradeItemRepository`, `gradeEntryRepository`, plus `gradebookServerReads`/`gradebookServerWriters` for the mover). Logic lives in `lib/gradebook/`:
  - `scales.ts` (pure): conversion to the course scale (`entryValue`: points ↔ grades by the official table `pointsToGrade`/`gradeToPoints`, raw points through `calculateGradeFromPercentage` with the item's key or the Oberstufe key `POINTS15_CUTOFFS`, symbols through the scheme), display (`formatEntry`, `formatGrade`, `formatAverage`) and the picker's choices (`valueChoices`). A tendency is the entry's own sealed `tendency` field (`+`/`-`, no 1+ and no 6-): it only shows, `entryValue` ignores it, and `value` stays the whole grade.
  - A course-scale change converts the stored grades (`saveScheme`): every stored item that follows the course scale first gets `convertFrom: <old scale>` (sealed), then the scheme is saved, then each item's grades are rewritten by `convertMark` (the official table, tendencies included) and the mark cleared. `itemScale` reads `convertFrom` as the item's scale, so values keep their meaning meanwhile, and `loadGradebook` finishes items still marked after an interruption. A stop between two grades of one item can leave that item mixed; items are small, so this window is accepted.
  - `schemes.ts` (pure): templates (`schemeFromTemplate`, names passed in), `termOf`, `itemTerm`, `itemCategory`, `defaultCategory`.
  - `averages.ts` (pure): weighted category, term and year averages (`studentAverages`), class averages per item.
  - `examGrades.ts` (pure), `teams.ts` (pure), `itemIds.ts`.
  - `gradebookData.ts`: page loading (`loadGradebook`, `loadExamGrades`), the value lookup, and writes (`saveScheme`, `saveMark`: stores a generated item before its first grade; an empty mark deletes the grade into the trash). An exam item's title and date always come from the exam; its term is stored only once chosen in the item dialog. `GradeEntry` queues its writes, so a mark always builds on the grade the previous write left.
- UI: `routes/courses/[id]/grades` with `courses/CourseTabs` (route tabs on both course pages), `components/gradebook/`: `GradebookTable` (read-only cells; a click opens the entry), `SchemeDialog`, `GradeItemDialog`, `GradeEntry` (list or cards, remembered in `gradebook_entry_mode`; every mark saves at once) and `GradeValuePicker`.

## Adding a grade type's own entry flow

A type issue adds a component under `components/gradebook/` opened from the item (for example a rubric for presentations). It writes only through `saveMark` or the repositories and keeps the result a `GradeEntryRecord` on the item's scale; extra structure (rubric scores, quiz parts) goes into new sealed fields on the item or the entry, added to the codec's `sealed` list. `entryValue` stays the only conversion into averages.

## Storage modes, trash, backup, GDPR

- The mover (`services/resultsMover.ts` `moveGradebook`) moves items and grades as stored rows after the roster and verifies them by id; `deleteOldCopy` clears the browser tables; hybrid → server skips items of courses the server no longer has.
- Hybrid deletes go to the local trash (kinds `grade_item`, `grade_entry`; course and student deletes carry their grades); `restoreRoster` puts back an item, and a grade only with its item and student and while the pair is free.
- The workspace backup (`archive/packer.ts`) carries `gradeItems` and `gradeEntries`; `archive/rosterImport.ts` `importGradebook` writes them after the roster, onto the course and student ids actually written; final items are derived from their new course again. Exam items wait for the exams: `importRoster` returns them and `importExamGradeItems` (called by `archive/unpacker.ts` after `importPayloadToServer`) writes them under the exam's new id. A grade whose item or student did not arrive is reported as failed. A single-exam backup carries none.
- GDPR: `gdpr/rosterSubject.ts` exports a student's grades with item and course titles and erases them (the server cascade, the local delete, the local trash and the teams).
