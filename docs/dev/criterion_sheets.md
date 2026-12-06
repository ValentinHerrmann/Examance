# Criterion sheets (issue #387)

Criterion sheets (Bewertungsbögen) grade presentations and projects criterion by criterion. User guide: [criterion-sheets](../user/criterion-sheets.md).

## Model

- **Library** (`criterion_sheets`, plaintext: a sheet holds no student data): `name`, `content` (`RubricContent`), `is_public`, `copied_from_id` (no FK), `synced_fingerprint`. Model `backend/app/models/criterion_sheet.py`, schema `backend/app/schemas/criterion_sheets.py` (camelCase content, unique ids, ascending levels), service `backend/app/services/criterion_sheets.py`, router `/criterion-sheets`.
- **Content**: `mode` `points` (a level per row from `levels`, row × `factor`; negative factors deduct) or `grades` (a grade per row on the course scale, `weight`); `grades[]` → `sections[]` → `rows[]`. A row is a `criterion` or a `comment` (free text per student, a score only with `scored`). Each sheet grade becomes its own gradebook column.
- **Grade items** carry a sealed snapshot `rubric: { sheetId, sheetName, content, gradeId }` and a shared `rubricGroup` per use of the sheet (`gradebookData.ts` `newRubricItems`). Library edits never change grades given. Points items are `scale: 'raw'` with `maxPoints = rubricMax` (top level × positive factors) and the grading key; grades items use the course scale. So `entryValue` needs no change.
- **Grade entries** carry sealed `criteria: Record<rowId, { value?, text?, fromTeam? }>` and `override`. `value` is `rubricValue` (points: Σ level × factor, at least 0; grades: weighted mean) unless `override` is set (a typed final grade).

## Code

- Pure core `frontend/src/lib/gradebook/rubrics.ts` (also used by the connector): structure, `rubricMax`, `rubricValue`, team copies (`teamCells`, `teamValues`), grading progress (`rubricProgress`), `validateRubric`.
- Writes only through `MarkWriter.rubric` / `rubricTeam` (queue + Undo); a typed mark on a rubric item sets the override, an empty one recomputes.
- UI: library page `routes/rubrics` with `components/rubrics/RubricEditor` (autosave). New grade (`NewGradeSheet`) has a second step for presentations and projects: sheet tiles, an inline new sheet (`createCriterionSheet` + `RubricEditor`), "without a sheet", then optional groups. Entry `components/gradebook/RubricEntry`: `RubricTargetList` (groups with members, then students without one; progress from `rubricProgress`; a list from the dialog's `@3xl`, a dropdown below), `RubricRowInput` per row, `RubricResult` (result and override) per grade; opened by the grades page for any rubric item's cell.
- Groups belong to one sheet use: every column of a `rubricGroup` holds the same `teams`, written only through `saveRubricTeams` (`gradebookData.ts`). They are edited in `TeamEditor` (also the item dialog's group editor), from New grade, the grading screen (`TeamsDialog`) or a column's settings.
- Print: `gradebook/rubricPdf.ts` (pure, pdf-lib through `pdf/labelKit.ts`), `rubricPrint.ts` adds the labels. Blank from the library, filled for the class from `RubricEntry`.

## Team modes

Per row, overridden by its section's `teamMode`; absent = `DEFAULT_TEAM_MODE` (`commonDeviation`), so a stored sheet stores only the other two. `common`: one value for the group; changing it at a member writes through `rubricTeam`, so it reaches the whole group. `individual`: never copied, hidden in the group view. `commonDeviation`: copied to members whose cell still has `fromTeam`; a member's own value differs and can be reset to the group's.

The item PUT answers a racing first insert of one item id with `409 ERR_GRADE_ITEM_EXISTS` (`serverWrite` `retryCode` sends it again as an update); an entry write whose student already has a grade on the item (`ERR_GRADE_ENTRY_EXISTS`, a stale view) is moved onto the stored entry's id by `saveMark`.

## Sharing

Gated by `exercise_sharing`, as exercises. Share/unshare (`PUT /{id}/sharing`; a copy is never shared as one's own), `GET /shared` (never names the owner), `POST /{id}/copy`, `POST /{id}/resync`: takes the source when the copy is unchanged since the last sync (`synced_fingerprint`, canonical JSON SHA-256), else `409 ERR_CRITERION_SHEET_CHANGED` unless `force`. No contributions.

## Agent scopes, trash, GDPR

- `rubrics:read`, `rubrics:write` (needs read); shared/copy/resync need `library:shared` (`services/agent_scopes.py`). Connector tools `bridge/tools/rubrics.ts`.
- Delete goes to the trash, kind `criterion_sheet`.
- The student's GDPR export (`gdpr/rosterSubject.ts`) lists the criterion rows of each rubric grade; backup, mover and archive import carry the sealed fields as part of the records.
