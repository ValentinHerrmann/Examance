# Collected grades (Sammelnoten)

Issue #443. User guide: [Collected grades](../user/collected-grades.md). Many small scored parts (short quizzes, homework checks, Artemis exercises) make one gradebook grade through the item's grading key, with configurable rules for students absent on the quiz day or in the lesson before. It follows the gradebook's recipe for a type with its own entry flow ([gradebook](gradebook.md) "Adding a grade type's own entry flow"); the result is an ordinary `GradeEntryRecord` on the course scale, so `entryValue`, averages, reports, the mover, backup and trash need nothing new.

## Data (all sealed, no backend schema change)

| Where | Field | Content |
|---|---|---|
| `GradeItemRecord` (type `collected`) | `collected: CollectedConfig` | `parts` (`id`, `title`, `date`, `maxPoints`, optional `previousLesson`, optional `artemis {host, courseId, exerciseId}`), `lessons` (ISO weekday + lesson periods), `rules {quizDay, lessonBefore}` |
| | `gradingKey` | the existing percent-cutoff key; `GradeItemDialog` edits it through `GradingKeyEditor` |
| `GradeEntryRecord` | `parts` | `Record<partId, {points?}>` |
| | `absences` | ISO dates only: never a reason, kind or other date |
| | `percent` | the computed percentage, kept for display |
| | `value` / `override` | the computed grade, or a typed one (`override: true`) |

`CollectedAction {maxShare, keepPoints, onlyIfBetter}` describes how a part counts; `COLLECTED_PRESETS` holds the five from the issue (`count`, `drop`, `dropBonus`, `halfBonus`, `ifBetter`), anything else shows as "custom". Defaults: quiz day `drop`, lesson before `count`.

## Computation (`lib/gradebook/collected.ts`, pure)

- `partStatus`: an absence on the part's date wins over one on its lesson before (`previousLessonOf`: the part's own date, else `defaultPreviousLesson` from the lesson weekdays, at most 14 days back). No points and no absence is `missing` and counts as 0.
- `partCheck(result)`: the Scores tab marks red and counts cells to check: `absentWithPoints` (absent on the quiz day, points entered, 0 included), `noPoints` and `zeroPoints` (present on the quiz day, which includes absent only the lesson before). Parts that do not count yet are never flagged.
- `collectedResult`: parts without a condition count first; an `onlyIfBetter` part counts only when its share beats the student's percentage over those (conditional parts never count toward each other's baseline). Bonus points can push the percentage over 100; `collectedGrade` caps at 100 for the key. Parts before a late joiner's `joinedOn` are left out (`lateJoiners`: only students added after the course's first roster, whose `joinedOn` is the set-up day, not the start of class); `MarkWriter` gets the lookup from the routes.
- `collectedValues` gives `percent` (one decimal) and `value` (the override kept) as of today: parts dated later do not count yet, so the collected page and the gradebook recompute on load (only changed entries are written; not in archived courses).

## Writes

Only through `MarkWriter` (`gradebook/markWriter.svelte.ts`), whose constructor takes a scheme getter:
- `collected(item, Map<studentId, CollectedChange>)`: points, added/removed absence dates, `resetOverride`; one Undo for all students.
- `collectedRecompute(item, studentIds)`: after parts, lessons, rules or the key change (also from the gradebook's item form) and on load; the active members get a result even without any points (a missing part counts as 0); typed overrides are kept.
- `mark()` on a collected item (the gradebook's `GradeCellEditor`) sets the override; an empty mark computes again. Every page's `MarkWriter` gets the scheme getter; without one the parts and absences are still kept.

Deleting a part leaves its points in the entries; nothing reads them and the page's Undo puts the part back with them.

## UI

`routes/courses/[id]/collected/[item]` (link: `collectedHref`), built like a criterion sheet's use page: `PageHeader`, `Tabs` (`?tab=scores|settings`), a page-owned `MarkWriter` and Undo in `FloatingNotice`. Components in `components/collected/`:
- `ScoresTab`: `.data-table` in `TableScroller fill` (students × parts, cards per student on phones); cells are `PartCell` (`manual-grading/ScoreInputCell` with a status tint and an absence `Menu`); the result column opens `GradeCellEditor`. `PartDialog` adds, edits and deletes parts.
- `ScoreImportDialog`: file or paste (`parseGradeTable`, which reads the Artemis score CSV: `;`, decimal comma, `-` as no score, `Max` row, summary rows skipped, `Username` matched to `artemisLogin` first) or Artemis (`ArtemisQuizPicker`); planning in `gradebook/collectedImport.ts`; matching through the shared `gradebook/ImportRowMatches`. New parts need a date (never guessed from the file); a re-import of an Artemis quiz targets the part with its `artemis` link.
- `AbsenceImportDialog`: `gradebook/absenceImport.ts` reads the school report (`Name`, `Vorname`, `Datum von`, `Datum bis`, `Tage`, `Art der Absenz`), keeps only part dates and lessons before of course members, and counts a partial day (`Tage` 0, "X. bis Y. Stunde") only where it overlaps the weekday's lesson periods. The preview shows counts only; the file is never stored.
- `CollectedSettings`: the shared `gradebook/ItemSettingsTab` (item form, delete to the trash) plus `LessonTimes` and two `RuleChoice` pickers (`ui/OptionTile` per preset, custom fields, an example line).

The gradebook offers the kind in `NewGradeSheet` (method `collected`, behind `$moduleOn('collected_grades')`); `gradeItemDetail` and `?grade=` open the page.

## Artemis

Reading (`POST /integrations/artemis/quizzes`, `/scores`, and the class list) sits on the relay's `read_router` without the `result_delivery` switch; sending stays behind it ([result sharing](result_sharing.md) "Artemis relay"). The quiz list comes from `quiz/courses/{id}/quiz-exercises`, results from `assessment/exercises/{id}/results-with-points-per-criterion` (latest result per login). The relay passes each result's percent `score` (`totalPoints` only sums feedback credits, which quiz results lack, so it is always 0; a result without a score is skipped). `artemisTable` keeps percents (`GradeTable.percent`) and `planPoints` converts them with the target part's maximum to one decimal, Artemis' default rounding, so the import matches its CSV export.

## Privacy

Absences are health-adjacent data: only bare dates relevant to a part are stored, sealed on the entry, and deleted with the item. The GDPR export (`gdpr/rosterSubject.ts`) lists part points, absence dates and the percentage per collected item. Test fixtures use made-up names only.
