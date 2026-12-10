# Criterion sheets (issue #387)

Criterion sheets (Bewertungsbögen) grade any kind of work but oral participation criterion by criterion (New grade → Criterion sheet; mostly presentations and projects). User guide: [criterion-sheets](../user/criterion-sheets.md).

## Model

- **Library** (`criterion_sheets`, plaintext: a sheet holds no student data): `name`, `content` (`RubricContent`), `is_public`, `copied_from_id` (no FK), `synced_fingerprint`. Model `backend/app/models/criterion_sheet.py`, schema `backend/app/schemas/criterion_sheets.py` (camelCase content, unique ids, ascending levels), service `backend/app/services/criterion_sheets.py`, router `/criterion-sheets`.
- **Content**: `mode` `points` (a level per row from `levels`, row × `factor`; negative factors deduct) or `grades` (a grade per row on the course scale, `weight`); `grades[]` → `sections[]` → `rows[]`. A row is a `criterion` or a `comment` (free text per student, a score only with `scored`). Each sheet grade becomes its own gradebook column.
- **Grade items** carry a sealed snapshot `rubric: { sheetId, sheetName, content, gradeId }` and a shared `rubricGroup` per use of the sheet (`gradebookData.ts` `newRubricItems`). Library edits never change grades given. Points items are `scale: 'raw'` with `maxPoints = rubricMax` (top level × positive factors) and the grading key; grades items use the course scale. So `entryValue` needs no change.
- **Grade entries** carry sealed `criteria: Record<rowId, { value?, text?, fromTeam? }>` and `override`. `value` is `rubricValue` (points: Σ level × factor, at least 0; grades: weighted mean) unless `override` is set (a typed final grade).

## Code

- Pure core `frontend/src/lib/gradebook/rubrics.ts` (also used by the connector): structure, `rubricMax`, `rubricValue`, team copies (`teamCells`, `teamValues`), grading progress (`rubricProgress`), `validateRubric`.
- Writes only through `MarkWriter.rubric` / `rubricTeam` (queue + Undo); a typed mark on a rubric item sets the override, an empty one recomputes.
- UI: library page `routes/rubrics` with `components/rubrics/RubricEditor` (autosave; sections are `RubricSectionTable`, icon-only menus so the table fits from `@3xl`). New grade (`NewGradeSheet`) picks a sheet (`rubrics/SheetPicker`, also the Sheet tab's "other sheet"), saves the items and opens the use's Plan tab.
- **A sheet use has its own page** `routes/courses/[id]/grades/sheets/[group]` (hrefs only through `utils/links.ts` `sheetUseHref`, `?tab=sheet|plan|grade|results|send|settings`, `slot`, `student`). The grades page never opens a sheet dialog: a header, a cell (`tab=grade&student`) and `?grade=` of a sheet item navigate there. Tabs live in `components/sheetUse/`:
  - `SheetTab`: the snapshot read-only (`RubricSectionTable readonly`), a quick link into `RubricEditor`, another sheet only while nothing is graded. Library edits reach the use only through `gradebookData.ts` `resheetItems` (keeps ids, weights, key, plan); once graded the owner confirms, and every entry without an override is recomputed through `MarkWriter.rubric`.
  - `PlanTab`: `gradebook/PlanBoard` (#430: one `PlanCard` per group with handle, number, name, date, topic and member chips, grouped by day in `scheduleOrder(…, { undatedFirst })` (every change is stored in that order; a card dropped on another day's card takes its date, `moveSlotTo`), a leading "No date" day with the `NewGroupCard`; two card columns beside the students while every seat keeps 2.5rem, else stacked; the seating plan never scrolls (`SeatGrid source` shrinks its seats and text); beside it `PlanPool`, the students as the course's active seating plan (`SeatGrid mode="source"`, today's `effectiveSeats`) or a list, grouped ones faded with their number; drag and drop through `@dnd-kit/svelte` (pointer for mouse/touch/pen, touch and pen at once after 4 px with `touch-none` chips, since the default 250 ms hold lost to scrolling on iPads; in the projector the browser keeps Escape for fullscreen, so a pick is cancelled with the Cancel button and a drag by dropping outside; Space for the keyboard, localised announcements) plus a pick-then-place path by tap or Enter; "Make groups" popover, Artemis import; the export is in the header's `SheetOutputs`, except in the plain item's group editor, `artemisExport`), autosaved through `saveSheetPlan`. Students in no group have no card: they stay solo slots (graded alone) and sit in the pool; a solo slot's stored date or topic is no longer shown or editable, so individual talks with dates use groups of one (`addGroup(…, memberIds)`, a drop on "New group"). Its **Projector view** (#430) is `sheetUse/PlanProjector`: the same plan state and autosave in `PlanBoard presentation` (big type, toolbar only "Add group" and "Make groups") on a `Modal size="cover"` in browser fullscreen; only names, groups, dates and topics are on screen.
  - `GradeTab` (was `RubricEntry`): `RubricTargetList` in schedule order with date headings, opening on today's first open slot; `RubricRowInput`, `RubricResult`.
  - `ResultsTab`: per slot and member, the values, overrides and members that differ from their group.
  - `SendTab` (#427): sending the filled sheets like exam results, see [result sharing](result_sharing.md#criterion-sheets).
  - Team sign-up link (#434): the Plan tab's "Teams by link" opens `SignupPanel`; students sign up their own teams, which join the plan when the use is opened. See [team sign-up links](team_signup.md).
  - `SettingsTab`: the column form `GradeItemDialog inline` (frame `InlineFrame` instead of `Modal`) and deleting the whole use in one trash group.
  - `SheetOutputs`: the one Print / export menu in the header.
- **The plan** of a use: `teams` plus `schedule: SheetSlot[]` (`{ id, teamId?, studentId?, date?, topic? }`, sealed on the grade item; array order is the order). Every column of a `rubricGroup` holds the same plan, written only through `saveSheetPlan`, which also sets each column's `date` to the first slot date (`columnDate`). The pure `gradebook/sheetPlan.ts` normalises it (`planRows`: one slot per team, one per active student without a group, stale ones dropped) and holds every edit (`moveStudent`, `moveSlot` for the agent connector, `moveSlotTo`, `addGroup`, `removeGroup`, `setSlot`, `makeGroups`, `withTeams`) and reader (`scheduleOrder`: by date, a day keeps its order; undated last for grading, results and sheet prints, `undatedFirst` in the plan editor and the plan PDF, where undated still has to be planned; `slotOf`). Drops in the editor are decided by the pure `planDrop` (a chip from the students dropped back on them does nothing); a group from a dropped student is named `uniqueTeamName`. Entries carry no date of their own. `PlanBoard` without `schedule` is also the group editor of a plain item's settings.
- Print: `gradebook/rubricPdf.ts` (pure, pdf-lib through `pdf/labelKit.ts`; prints the slot's date and topic under the student line), `rubricPrint.ts` adds the labels (`filledSheets` for one group or all), the schedule through `gradebook/schedulePdf.ts`. Artemis team files only through `gradebook/artemisTeams.ts` + `gradebook/ArtemisExport`; logins (`artemisLogin`) come from an Artemis class-list load or the team import.
- Home: `home/homeData.ts` `sheetUseTasks` lists a use once: talks today, else partly graded, else talks later this week.

## Team modes

Per row, overridden by its section's `teamMode`; absent = `DEFAULT_TEAM_MODE` (`commonDeviation`), so a stored sheet stores only the other two. `common`: one value for the group; changing it at a member writes through `rubricTeam`, so it reaches the whole group. `individual`: never copied, hidden in the group view. `commonDeviation`: copied to members whose cell still has `fromTeam`; a member's own value differs and can be reset to the group's.

The item PUT answers a racing first insert of one item id with `409 ERR_GRADE_ITEM_EXISTS` (`serverWrite` `retryCode` sends it again as an update); an entry write whose student already has a grade on the item (`ERR_GRADE_ENTRY_EXISTS`, a stale view) is moved onto the stored entry's id by `saveMark`.

## Group edits and grades

Team grades live only as per-student cells tagged `fromTeam` (issue #434), so every plan edit goes through `PlanTab.change`, which asks `gradebook/teamRegrade.planImpact` what it does to grades:

| Edit | Grades |
|---|---|
| A student changes group (leaves, moves, solo ↔ group) and has a grade on the use | every grade of theirs on the use is deleted |
| …into a graded group | they take over its shared rows (`inheritCells`, read from the members who stayed); individual rows stay empty |
| A graded group is removed, replaced (make groups, Artemis import) or loses all its original members | its whole grading is deleted |
| Remaining members of a group that lost or gained members | kept |

An edit that deletes anything waits for `RegradeWarning` (danger dialog listing per student and group what goes); on confirm the impact is recomputed on the current plan (groups a sign-up added meanwhile are carried over with `sheetPlan.carryNewGroups`), `MarkWriter.regroup` deletes as one trash group and writes the inherited cells, and only then is the plan stored. A delete that fails partway keeps the groups and the dialog, which then lists what is left (deleted grades are in the trash). An edit that only hands over values changes the plan at once and queues the inherited cells, which are skipped if the student left that group before they are written.

## Sharing

Gated by `exercise_sharing`, as exercises. Share/unshare (`PUT /{id}/sharing`; a copy is never shared as one's own), `GET /shared` (never names the owner), `POST /{id}/copy`, `POST /{id}/resync`: takes the source when the copy is unchanged since the last sync (`synced_fingerprint`, canonical JSON SHA-256), else `409 ERR_CRITERION_SHEET_CHANGED` unless `force`. No contributions.

## Agent scopes, trash, GDPR

- `rubrics:read`, `rubrics:write` (needs read); shared/copy/resync need `library:shared` (`services/agent_scopes.py`). Connector tools `bridge/tools/rubrics.ts` (also `rubric_resync`). Sharing a sheet stays the teacher's consent: no agent route.
- Sheet uses through the connector (student scopes, so `allow_agent_student_data` + `all-server`): `gradebook:read` (GET courses, roster students and enrolments, grade items and entries), `gradebook:write` (needs `gradebook:read`, `rubrics:read`; PUT grade items: `sheet_use_create`, `sheet_use_plan`), `grades:suggest` (needs `gradebook:read`; PUT grade entries: `sheet_grades_suggest`, same legal warning as `scores:write`). No agent route deletes. Tools `bridge/tools/gradebook.ts`, loading and sealing `bridge/gradebook.ts` over the pure `repositories/sealedMapping.ts`, `gradebook/sheetUse.ts` (`newRubricItems`, `withPlan`, `rubricEntryValue`) and `gradebook/sheetPlan.ts`. Item and entry PUTs take an optional `expected_updated_at` (412 `ERR_SEALED_ROW_STALE`), which the connector always sends for rows it read.

## Agent suggestions

- A grade an agent wrote carries sealed `agent: { note, at, confirmedAt? }` (`GradeEntryRecord`, `GRADE_ENTRY_CODEC`). Pure rules in `gradebook/agentGrades.ts`: `isUnconfirmedAgentEntry`, `countedEntries`, `agentEntryBlocked` (the agent writes only an empty grade or its own open suggestion), `confirmedAgent`.
- An open suggestion counts nowhere: `valueLookup` (averages) skips it, `studentDone` (course card, home tasks) treats it as not graded, `filledSheets` refuses to print it, the table cell and Results tab show it grey with a robot. The GDPR export lists it as `aiSuggestion`. The server cannot see the flag, so these client checks are the only gate.
- Confirming is per student and column (`MarkWriter.confirmAgent`, the `AgentBadge` in `RubricResult`), never in bulk. A teacher write over an open suggestion (`saveMark`, also a typed grade moved onto it by `moveOntoStored`) keeps it open but stamps `editedAt` (`teacherTouched`), after which `agentEntryBlocked` refuses the agent; the undo restores the earlier mark. The Grade tab's progress ignores open suggestions like `studentDone`.
- The connector expects each grade's `updated_at` from its own last write (`putEntry` returns it), so several suggestions for one student in one call do not refuse each other.
- Delete goes to the trash, kind `criterion_sheet`.
- The student's GDPR export (`gdpr/rosterSubject.ts`) lists the criterion rows of each rubric grade; backup, mover and archive import carry the sealed fields as part of the records. A whole-workspace archive also carries the own sheet library (`archive/libraryImport.ts`); on import a sheet whose id another account holds gets a fresh one and the grade items' `rubric.sheetId` follows it (`remapSheetUses`).
