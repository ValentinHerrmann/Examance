# Classroom participation

Issue #389. User guide: [Classroom participation](../user/participation.md). Builds on the [gradebook](gradebook.md) (issue #375) and [courses](courses.md) (issue #374). Teachers collect oral participation as many small, dated observations ("notes") per student, keep a legally sound log of them, and take a suggested grade over into the gradebook. Notes are bound to a course and a student, not to an item.

## Model

| Entity | Server | Hybrid home | Plain | Sealed |
|---|---|---|---|---|
| Participation note | `participation_notes` (migration `0085_participation_notes`) | `db.participationNotes` (Dexie version 20) | `id`, `course_id`, `student_id`, `created_at`, `updated_at` | lesson `date`, `symbol`, `value`, `tendency`, `comment`, `recordedAt`, `editedAt`, `history`, `deletedAt` |
| Participation period | `grade_items` row of type `oral` | `db.gradeItems` | | `GradeItemRecord.participation`: `from`, `to` (ISO dates, inclusive), optional `minEntries` |
| Calculation | inside `courses.details_*` | `db.courseDetails` | | `GradingScheme.participation`: `calc` (`mean` or `points`), `thresholds` (`{minPoints, value}[]`) |
| Symbols | inside the scheme | | | `GradingScheme.symbols`: `{symbol, value \| null, points?}` |
| Seating plans | inside `courses.details_*` | `db.courseDetails` | | `CourseRecord.seatingPlans`, `activeSeatingPlanId` |
| Taken-over grade | `grade_entries` | `db.gradeEntries` | | `GradeEntryRecord.takenFrom` (the suggestion that was taken) |

- Codec: `PARTICIPATION_NOTE_CODEC` in `crypto/recordCodec.ts`, AAD `participationNote:v1:<id>:<course>:<student>`, so a payload copied onto another row fails to open. `seatingPlans` and `activeSeatingPlanId` ride in `COURSE_CODEC`, `participation` in `GRADE_ITEM_CODEC`, `takenFrom` in `GRADE_ENTRY_CODEC`.
- Notes follow the account's results mode like grades (`resultsAreLocal()`): the server in `all-server`, this browser in `hybrid`. Never write them to the other side outside `services/resultsMover.ts`.
- A note without a decryptable payload (`decryptFailed`) is never written back (the codec refuses it), is counted separately as unreadable and appears in the log and the CSV as unreadable; it is never dropped.

## Legal log

The note log is the evidence of how a participation grade came about, so nothing in it is rewritten silently.

- `recordedAt` is the moment the note was typed and never changes. The lesson `date` is editable (late entries); a note belongs to the period whose range contains its date.
- Every edit (`editNote` in `lib/participation/notes.ts`) pushes the previous version, with the edit time, onto `history` and sets `editedAt`. An edit that changes nothing writes nothing.
- A delete is a **tombstone** (`deletedAt`): the note stays in the log, struck through, and out of counts and suggestions. `restoreNote` brings a tombstone back as a new edit (the deleted version stays in `history` with its `deletedAt`), but only the Undo of a delete uses it: the UI offers no restore for an old tombstone.
- **Erase if fresh** (`isFresh`, `FRESH_MINUTES` = 100): a note deleted within 100 minutes of `recordedAt` and never edited is erased for good (permanent delete, no trash, no tombstone). That covers the Undo after a tap and a delete from the log shortly after. The UI says which of the two a delete does. The server enforces its own window, 105 minutes from its `created_at` (`422 ERR_NOTE_NOT_FRESH`), so a wrong browser clock cannot erase an old note; the client then writes a tombstone instead. A move or a backup import resets `created_at`, so a moved note can be erased in that window once more.
- Notes have **no trash kind**. `DELETE /participation/notes/{id}` is permanent-only: without `?permanent=true` it answers `422 ERR_PERMANENT_REQUIRED`. It serves only the fresh-erase; a student's GDPR erasure removes their notes with the student (see [trash](trash.md)).
- **Compare-and-set.** `PUT /participation/notes/{id}` takes an optional `expected_updated_at`. `upsert_sealed` (`services/sealed_rows.py`) answers `412 ERR_SEALED_ROW_STALE` when the stored `updated_at` differs, also when the row is gone, so an edit made on a stale copy never resurrects a note erased elsewhere. It is `412` and never `409`, because the offline queue drops a write answered `409`. The client (`participationRepository` raises `NoteConflictError`, `NoteWriter` handles it) re-reads the note and applies the same change once more onto the stored copy, so no version is lost; if the note is gone, it leaves the list with a notice. The hybrid path does the same check in one Dexie transaction.
- A write that is queued offline drops `expected_updated_at`: queued writes of one note replay in order, and a precondition would make the replay fail.
- While a write of a note waits in the offline queue (`noteWritePending`), every later write and the fresh erase of that note queue behind it instead of going out directly, and `NoteWriter` takes its own copy instead of re-reading the server, which does not have the note yet. Otherwise Undo of a note logged on a bad connection found nothing to delete and the queued write brought the note back. A re-read that fails for lack of a connection also falls back to the list's copy, so a delete offline becomes a queued tombstone.
- `created_at` is a second witness, the server's receipt time, and only in `all-server`. It never changes on an upsert, but a storage-mode move or a backup import resets it. `recordedAt` (sealed, written by the client) is therefore the reference.

## Suggestion and take-over

`suggestion(notes, scheme, range)` in `lib/participation/notes.ts` is pure and returns `{value, count, belowMin, points}`.

- Symbols are the course's own list: a name, a `value` on the course scale or `null` ("counts for nothing", only a note), and `points` for points mode.
- `calc: 'mean'`: the mean of the valued live notes in the range (two decimals). A note counts through its symbol's value, else its direct grade (`value`, with the picker's grade buttons). `calc: 'points'`: the sum of the symbols' points, mapped through `thresholds` (the highest `minPoints` reached); direct grades count nothing there. The quick sheet offers grade buttons only with `scheme.participation.grades` ("Also log grades directly", off by default), without symbols, or when editing a note that already holds a direct grade.
- `count` is every live note in the range, **including notes worth nothing**; tombstones do not count. `belowMin` compares it with `minEntries`.
- The result is a **suggestion only**. Nothing counts in averages before the teacher takes it over: one student or "take over all" (which skips students below the minimum). Take-over stores a normal grade through `saveMark`/`importMarks` with `takenFrom` set to the suggested value and the value itself a whole grade (never a decimal), so `entryValue` and the averages stay unchanged.
- The **changed** flag shows when the live suggestion differs from `takenFrom`. A grade the teacher typed, or a course-scale conversion (`convertMark`), clears `takenFrom`, so the flag disappears and the grade is the teacher's own.

## Periods

A period is a `GradeItem` of type `oral` with `participation: {from, to, minEntries?}` (default range: the current term, `termRange` in `lib/gradebook/schemes.ts`); several per term are allowed. The item's `date` is `from`. An `oral` item without a range stays an ordinary item, and `GradeItemDialog` switches "collect from notes" on. Deleting a period never touches the notes, since they belong to course and student. The New-grade tile "Oral participation" creates the item at once and opens the participation page.

## Seating plans

Pure logic in `lib/participation/seating.ts`; the plans live in the sealed course details (`CourseRecord.seatingPlans`, `activeSeatingPlanId`).

- A `SeatingPlan` is a grid (`cols` × `rows`) of toggled cells (`"c,r"`). Each toggled cell is a one-seat table; toggled cells that touch over four neighbours form **one table** (`tablesOf`, connected components). `front` (`top` or `bottom`) marks the board side.
- One student per cell; seats may be empty. A student may sit at two cells (computer rooms): `doubleSeated` lets the editor warn, nothing forbids it, and the view shows the student at both seats. Toggling a cell off frees its seat.
- Several plans per course, one active. Bounds: `MAX_GRID` 20 columns and rows, `MAX_PLANS` 10, so a sealed course stays far below the payload cap (200 kB; a 422 is not queued).
- **Day change**: `dayChange: {date, seats}` holds seats for one date only. `effectiveSeats(plan, today)` uses it on that date and ignores it otherwise; `pruneDayChange` drops an old one on every save.
- Seat labels come from `seatLabel` (`utils/studentQr.ts`): the given name, plus the surname's initial when a classmate shares it.
- Every course-details edit goes through `courseRepository.update(course, change, key)` (`repositories/rosterRepository.ts`): a read-modify-write that re-reads the stored course and applies `change`, so a save from a stale copy never wipes `seatingPlans` or the scheme. Course form, `saveScheme`, the course page and the seating editor all use it; updates of one course run one after another. Never save a whole course from a copy read earlier.

## Code

- Server: `app/models/participation.py`, `app/routers/participation.py` (`GET /participation/notes?course_id=&student_id=`, `PUT`, permanent-only `DELETE`), `services/sealed_rows.py` (`upsert_sealed(..., expected_updated_at=)`). Writes carry the `server_results` gate, reads and deletes never do; a changed `course_id` or `student_id` on a known id answers 404.
- Client: the only reader and writer is `repositories/participationRepository.ts` (`participationNoteRepository`, plus `participationServerReads`/`participationServerWriters` for the mover and the backup). Logic in `lib/participation/`:
  - `periods.ts` (pure): `periodsOf`, `currentPeriod` (the `oral` items with a range; the page's period choice).
  - `suggestions.ts` (pure): `suggestionsFor` (per item and student, over `notesByStudent`), `changedCells` (taken-over grades the live suggestion moved away from), `takeOverMark` (the suggestion as a whole grade: through the 15-point table with a tendency where the scheme uses them, else rounded; whole points on 0–15), `formatSuggestion`.
  - `notesExport.ts`: `exportNotesCsv` (one student's or the whole course's log as CSV, audit-logged through `gdpr/exportAudit.ts`).
  - `notes.ts` (pure): `notesInRange`, `entryCount`, `noteValue`, `suggestion`, `studentStats`/`statsByStudent` (count, the marks as read for the chips, a comment flag, the suggestion), `editNote`, `tombstone`, `restoreNote`, `isFresh`, `notesCsvRows` (every version and tombstone; feed to `csvBytes`).
  - `seating.ts` (pure): see above, plus `dropPick` (the editor's tap-to-pick: a pick from a seat stays seated until placed, swaps with an occupant, and the same seat cancels; a pick from the list takes the seat and its occupant becomes the next pick), `remapSeats`, `stripStudent`, `emptySeats`.
  - `finalGrade.ts` (pure): `gradeOptions` (whole grades with tendencies, or 15–0 points, on the item's scale), `withStored` (a taken-over decimal as an option), `markKey`.
  - `noteWriter.svelte.ts` (`NoteWriter`): page-owned, the one write path for log, edit, delete (fresh-erase or tombstone) and Undo; writes run on a `WriteQueue`, each returns an `Undo`, a 412 is re-read and re-applied.
- UI: `routes/courses/[id]/participation` inside `courses/CoursePageFrame` with `courses/CourseTabs`; `components/participation/` (`LessonDateBar`, `ParticipationList`, `SeatingView`, `SeatingEditor` `open()`, `NoteSheet`, `StudentLog` `open(studentId)`, `MarkPicker` as the one symbol-and-grade chooser, `MarkChips`, `FinalGradeSelect`, plus `NoteVersion`, `FrontMarker`, `seatGrid.ts`); member order everywhere through `courseRoster` `classOrder`. Help topic `participation` (anchors `#notes`, `#seating`, `#log`, `#grade`).
- Entry is tap-first (owner, after the first preview): a tap on a row or a seat opens `NoteSheet` for that student; a complete mark tapped there with no comment typed logs at once and closes (a bare digit waits for + or −, a typed comment for Save). There is no stamp mode and no long-press. Rows and seats show the marks as `MarkChips` (eight on a row, three on a seat, then "+n") and a comment icon.
- The final grade is set on the participation page too: with a period, each list row ends in `FinalGradeSelect` (the scale's grades, "Suggestion …" first, stored through a page-owned `MarkWriter` with `takenFrom`), and "Take over all" sits in `LessonDateBar`, both through `suggestions.ts` `takeOverMarks`/`takeOverMark` like `GradeEntry`, which keeps its take-over row for the gradebook; `GradebookTable` marks "changed" and `GradeCellEditor` shows count and suggestion. The sliders button opens `gradebook/SchemeDialog` with `focus="participation"`: only the symbols (sign → grade, mean is the default calculation) and the suggestion settings.
- Phone layout: `SeatingView` shows only the tables' bounding box (`seating.ts` `usedCells`; a plan without tables shows its empty state) and never scrolls sideways: a plan wider than the screen at 4 rem per seat (measured, so it follows the text size) is scaled as a whole with CSS `zoom` (layout zoom, so taps still hit their seat; 2 px slack against subpixel rounding; a `transform` with the height set by hand where `zoom` is unsupported); the plan always has a definite width, so seated names truncate instead of widening seats past the screen (the editor grid likewise). `SeatingEditor` keeps 2.75 rem cells (tap precision; only rooms wider than 7 columns scroll on a 360 px phone), lets the dialog body scroll below `@md` and wraps the pick list above the grid (no nested scroller).
- Helpers added with this issue: `utils/writeQueue.svelte.ts` (`WriteQueue`, shared with `MarkWriter`), `utils/longPress.ts` (action for long-press, right-click and the Menu key; swallows the click after a long-press; also used by `latex/PageEditLayer`), `seatLabel` (`utils/studentQr.ts`), `csvBytes` (`analytics/csvExport.ts`, quoting and formula guard of the grades CSV; the log CSV export is audit-logged through `gdpr/exportAudit.ts`).

## Storage modes, trash, backup, GDPR

- The mover (`services/resultsMover.ts` `moveParticipation`) runs after the roster: to the server only notes of live courses, verified by id; to the browser `bulkPut` with a count check; `deleteOldCopy` clears the table. A move resets the server `created_at`; `recordedAt` stays.
- Notes have no trash entries of their own. A course delete and a student delete carry their notes inside the `course` and `roster_student` entries (server `snapshot_course`, `snapshot_roster_student`; hybrid `captureLocal` rows); `restoreRoster` puts notes back after the enrolments, only for live courses and students. `purge_server_roster` erases notes before the students.
- Deleting a persistent student (`deleteStudents`) frees their seats in every plan of the results' home (`courseRepository.dropFromSeats`); a restore from the trash does not seat them again. The one-day change is re-read on its day: the editor takes the day at `open()` and at each save, the seating view again whenever the page becomes visible.
- The workspace backup carries the notes; `archive/rosterImport.ts` imports them after the students onto the remapped ids and re-saves the new courses with their seats remapped (`remapSeats`), because courses are imported before students.
- GDPR (`gdpr/rosterSubject.ts`): the export lists the student's notes with their full history and their seats; the erasure deletes the notes and strips the student from `seats` and `dayChange` of every course (like teams). A sealed server trash entry cannot be stripped, so a trashed course keeps the student's pseudonymous id in its seats until the entry expires (7 days); the same accepted limit as for teams in the [gradebook](gradebook.md). The student's notes inside such an entry are stripped.
- Rollover (`courses/rollover.ts`): the plans are copied without seats and day changes (`emptySeats`), and the scheme with its symbols and participation settings is copied.
