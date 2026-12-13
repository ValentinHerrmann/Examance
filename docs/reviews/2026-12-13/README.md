# Examance — comprehensive code review (2026-12-13, at 0.10.6 / 2be9ba0)

Read-only review. 17 slice reviewers each read every non-test file of their slice in full (~157k lines of frontend, bridge and backend; i18n parsed separately), plus 6 cross-cutting reviews (frontend security, backend security, privacy data flow, frontend reuse, frontend quality, backend quality/reuse). About 300 findings in total; this file ranks the ones that matter and groups the rest into themes. Details, scenarios and fixes are in the per-slice reports next to this file; `BRIEF.md` is the brief every slice reviewer followed. Line numbers refer to the commit above.

Confidence: **✔** = verified by the orchestrator in code, **C** = confirmed by the reviewer by tracing, **P** = plausible, needs a runtime check.

---

## 1. Fix first (data loss or security, small fixes)

| # | Sev | Where | Defect | Conf |
|---|---|---|---|---|
| 1 | **HIGH** | `frontend/src/lib/components/courses/CourseRoster.svelte:74` | After a *successful* `deleteStudents`, the `else if` condition is false and control falls into the `else` → `eraseRosterStudent`. Every roster **Delete permanently erases** students (notes, trash, GDPR audit) instead of trashing them. One-line fix. | ✔ |
| 2 | **HIGH** | see advisory A01 | Trash restore authorization. | — |
| 3 | **HIGH** | see advisory A02 | Key wrap handling in enrolment scope. | — |
| 4 | **HIGH** | `frontend/src/routes/exams/+page.svelte:291` | Retention modal "Delete data" only runs `deleteLocalCascade`, never the server delete. Hybrid: only copy of results deleted with no trash/confirm; all-server: exam reappears. | ✔ |
| 5 | **HIGH** | see advisory A09 | Personal data at rest in the browser. | — |
| 6 | **HIGH** | `frontend/src/lib/db/hygiene.ts:40,48` | All-server idle lock / sign-out wipes every vault table even when this browser holds the only copy of "stray local results" (`workspace.ts:293`). | C |
| 7 | **HIGH** | `backend/app/services/trash.py:63` `TABLE_ORDER` | `exam_exercises` restored before `exercises` → a restored library exercise silently leaves every exam it was in ("parent_missing"). | C |
| 8 | **HIGH** | `backend/app/services/exam_contributions.py:542`, `routers/exam_contributions.py:253` | Deferred `logo_content` read on a plain `db.get` in AsyncSession → `MissingGreenlet` 500; accepting a logo proposal never works. | C |
| 9 | **HIGH** | `frontend/src/lib/archive/conflicts.ts:311` + `unpacker.ts:441` | Import-as-copy keeps archived submission ids: hybrid moves graded submissions out of the original exam; all-server 409s each one. Existing test pins the bug. | C |
| 10 | **HIGH** | `frontend/src/lib/repositories/exerciseResourceRepository.ts:164` `commit()` | Deletes old server files before uploading; a renamed server-only file can no longer be fetched → lost (save and autosave). | C |
| 11 | **HIGH** | `frontend/src/lib/scan/ingest.ts:498` `mergeScannedStudent` | Drops `rosterStudentId` and `examOverrides`; scanning a course-synced student breaks the course link (#374). | C |
| 12 | **HIGH** | `frontend/src/lib/grading/omrTemplatePrep.ts:348` | Saves a `stale` template (0 bubbles / <4 fiducials); `omrTemplatePins` reuses it as ready and can pin it to the server permanently. | C |
| 13 | **HIGH** | `frontend/src/lib/components/verify/McItemVerificationCard.svelte:327` | Window keydown ignores modifiers, `e.repeat`, open dialogs: Ctrl+C confirms and advances, holding `c` confirms the whole queue unseen, keys act behind modals. | C |
| 14 | **HIGH** | `frontend/src/routes/exam/[id]/content/+page.svelte:274` | Exercise-link saves not serialised; out-of-order `PATCH /exams` keep the older order and the next load reverts the teacher's edit. | C |
| 15 | **HIGH** | `frontend/bridge/tools/annotations.ts:187` (+ `scores.ts:259`) | Agent `annotations_set` checks lock/rows once before the retry loop; `PUT …/scores` has no precondition → agent can undo a teacher's confirmation and double-count stamps. | C/P |
| 16 | **MED-HIGH** | `frontend/bridge/tools/annotations.ts:50` `rowFromMarks` | Drops `partsReviewedAt`: marking part b reopens confirmed part a. Reuse `keepConfirmedParts`. | ✔ |

## 2. Security and privacy

The security and privacy findings of this review (62 slice findings plus the cross-cutting ones) are tracked as 17 private security advisories, A01 to A17, until they are fixed. Details stay out of this public copy.

| Advisory | Severity | Area |
|---|---|---|
| A01 | high | Trash restore authorization |
| A02 | high | Key wrap handling in enrolment scope |
| A03 | high | Password and data-key derivation |
| A04 | medium | Key envelope integrity |
| A05 | medium | Session and token revocation |
| A06 | medium | Serving user-uploaded files |
| A07 | medium | Result mail handling |
| A08 | medium | Personal data in server logs and records |
| A09 | high | Personal data at rest in the browser |
| A10 | medium | Data subject rights and erasure |
| A11 | medium | Problem report publication consent |
| A12 | medium | Class statistics privacy |
| A13 | medium | Team sign-up links |
| A14 | medium | Agent connector hardening |
| A15 | medium | Server-side enforcement of account settings and input |
| A16 | medium | Resource limits for untrusted content |
| A17 | medium | LaTeX sandbox configuration |

**Checked and clean** (worth knowing): object-level authz across all 50 routers (no IDOR found), cookies/JWT/refresh rotation, reset/registration tokens, login timing, CORS/origin guard, LaTeX sandbox (`shell_escape=f`, `openin/openout_any=p`, manifest-restricted file serving), blob path checks, Artemis SSRF allowlist, AES-GCM IV handling, non-extractable KEKs, recovery-code entropy, `{@html}` only in the escaped `LatexViewer`, student result page (fragment token, sanitised content), CSV formula guarding, archive import (GCM-authenticated, bomb-capped).

## 3. Correctness themes (medium, many instances)

1. **Lost updates: no compare-and-set on many writes.** Rubric autosave (`RubricEditor.svelte:33`, bridge `rubric_update`), grading-key save from stats (`GradingKeyPanel.svelte:43`), `ScoreGrid` per-student saves, `examSync`/`AssignVersionsDialog` whole-record saves, `cascadeGroupMetadata` PATCHing every sister with stale records, `GradeItemDialog` inline form, `McItemVerificationCard` concurrent saves. Pattern fix: `expected_updated_at` everywhere + `createAutosave` serialisation.
2. **State that survives a route param change.** Overview, scan, students, export, review pages (`scan/+page.svelte:75` non-reactive `examId` → uploads to the previous exam after "duplicate exam").
3. **Optimistic local mutation before the save succeeds.** `GradingSession.saveOnce` (erased marks reappear), score edits during load overwritten, unmount drops edits made during an in-flight save, async settings tiles desync on failure, `ExamBulkActions` sets keep-flag before delete.
4. **Swallowed failures that then lose data.** `ScanPass` aborts the whole upload on one bad PDF; `decodeQr` worker errors silently glue pages to the previous student; `changeSubmissionVersion` trashes OMR rows after a failed re-read; `getStructure` silently falls back to a stale mirror for archive/export; team-signup submissions that fail to decrypt are deleted server-side; settings wipe swallows errors; worker pool `terminate()` never settles pending promises (scan pipeline hangs).
5. **Hybrid/all-server parity gaps.** Items 4, 6, 9 above plus `deleteOldCopy` clearing skipped course rows (`resultsMover.ts:425`).
6. **Scoring / data-model mismatches.** MC sc/tf penalties not clamped at zero (docs say never below zero), mc scoring ignores `maxPoints`; server `latex_score.py` far weaker than client `exerciseStructure.ts` but overwrites `max_points`; MC answer key diverges after diff/variant edits; "save as new version" drops `penalty`/`variant_key`; OMR-owned MC scores editable via ReviewDialog/ScoreGrid/PasteImport; rollover scrambles class order; same-name students without LMS id share a pseudonym; `students/+page.svelte:47` compares raw HMAC instead of `joinKey`; retention shown expired a day early (UTC parse) and `examMapping` invents retention dates that can overwrite the server's.
7. **Robustness against untrusted input.** Two items are tracked in advisory A16; no pixel cap on scan viewport; 27 Mpx chart PNG export on iPad; compile cache keyed on resource ids not bytes (stale PDFs); unescaped exam metadata in `examDocument.ts:82` breaks compiles on `& % #`.

## 4. Reuse and duplication (CLAUDE.md "a second implementation is a bug")

Frontend
- Exam total/max/grade computed in 6 places (`GradingSession`, `ScoreGrid`, `scoreBoxes`, `examResults`, exam page; `overallScores.examMaxPoints` dead) → one `grading/examTotals.ts`. ✔
- `err instanceof Error ? err.message : …` ×~120 → `errorText()` next to `apiErrorMessage`.
- Round-to-2 + decimal-comma printers ×~20 → `round2` / `formatPoints` in `utils/format.ts`.
- Exercise points "LaTeX score else maxPoints" ×4 (keeper `variantPoints`, move next to `scoreParser`).
- Mean ×4 in gradebook; `plainCopy`/`copy`; `examChecks.byCodeUnits` = `compareCodeUnits`; `sameBytes` ×4; page-to-canvas helper ×5; viewport-clamp ×4 (Menu/Popover/Tooltip/SuggestInput); `isActive`/`dataKeys` duplicated in AppNavbar/NavDrawer; `ModuleBlockList`/`ModuleToggles`; `describeHttpErrors` ×2; school-year rule ×2; three `ScannedSubmissionItem` interfaces; `classOrder` re-implemented; `DiffFlow` hand-rolled API→record mapper.
- Keepers bypassed: `pdfBytesToUrl` (6 sites), `defaultRetentionUntil` (3), `createCopyState` (2), `formatDate` (gradebook `toLocaleDateString`), `exportDateStamp`; no shared `ProgressBar`, `debounce`, `sleep`.
- Reuse-map drift: no stale entries, but many keepers missing (`apiErrorMessage`, `pdfBytesToUrl`, `createCopyState`, `exportDateStamp`, `variantPoints`, `formatPercent`/`$fmt`, `calculateGradeDetail`, `randomCode`, `EmptyState`, `safeLocalStorage`).

Backend
- `owner_may_share` subquery copied in `exercise_sharing.py:41` and `criterion_sheets.py:40` (fail-closed privacy gate) → one helper. ✔
- `HTTPException(headers={"code": …})` ×119 with 8+ local `not_found`/`_error` wrappers → `app/errors.api_error`; ERR_ codes missing/inconsistent (`ERR_STEP_EXPIRED` vs `ERR_FACTOR_REQUIRED`).
- `_by_lookup` (result_shares/team_signups), `aware()` ×6 despite `tokens.aware`, SHA-256 hex ×5, `notice_mails` ×2, course ownership ×2, `get_sheet_owner`/`get_signup_owner`, `_decode_payload` ×2, `_strip_trash` in two migrations.
- Reuse map lacks `tokens`, `crypto` async hashing, `blob_store`, `step_up`, `login_throttle`, `agent_tokens`, `pseudonyms`, `mfa`, `jwt`.

## 5. Code quality and project rules

- **File size** (rule ~600): `unlock/+page.svelte` 685, `McItemVerificationCard` 691, `PrintPlan` 656, `ScanCanvasViewer` 620, `GradingSession` 615; libs `engine.ts` 995, `schema.ts` 964, `ingest.ts`/`omrShape.ts` 678; backend `trash.py` 986, `exam_contributions.py` 721, `exam_sharing.py` 705, `exercise_sharing.py` 647, `routers/auth/session.py` 662. Fat routers: `exams.py`, `submissions.py`, `auth/session.py` (routers importing routers).
- **Runes**: no legacy syntax anywhere. ✔
- **Blocking I/O in async**: `texlive_tree.py:57`, `latex_assets.py:39` `read_bytes()`; texrunner `copytree`/`copyfile`/reads on the event loop.
- **Migrations**: 0008 no-op downgrade of 21 columns ✔; 0003 downgrade fails with library exercises; 0093/0059/0060/0069 lossy; 0079 orphans; 0038 imports app code at module level. Missing indexes: `exercises.copied_from_exercise_id`, `audit_logs.created_at`, several `expires_at`.
- **Dead code**: ~15 unused exports (`examMaxPoints`, `checkSimdSupport`, `moduleEnabledIn`, `packLines`, `hasUnconfirmedAgentEntries`, …), `db/migrations.ts`, dead all-local `isAuthenticated` branches, `SHOW_ROSTER_TAB`, a "TEMPORARY, remove before merging" block in `UpdateNotice`.
- **Debug output**: 6 `console.log` in `omrTemplatePrep.ts`. ✔
- **i18n** (`F14-i18n.md`): 31 certainly orphaned keys, hard-coded English in several components (`GradingSession.svelte:443`, `compiler.ts`, `ExerciseDiffModal.ts`, stats labels), `scanning.errorNoSessionKey` uses "du" in teacher UI, terminology drift (Muster/Vorlage, Bewertungsraster/Kriterien).
- **a11y**: `Field` doesn't link hint/error to the control; NavDrawer lacks focus trap/dialog role; Tabs panels, FilterPills `aria-pressed`, SuggestInput `aria-activedescendant`. Native `confirm`/`alert`/`prompt` still used in scan page, grade/mc, archive password.
- **`any`**: ~210 outside tests, concentrated in API mappers (`serverImport.ts`, `unpacker.ts`, `examRepository.ts`) → use generated OpenAPI types.

## 6. Doc vs code mismatches to correct

- Further doc corrections belong to advisories A03 and A08.
- `storagePolicy.serverCompileConsent` documented but nonexistent; browser compile silently falls back to the server.
- `exam_sharing.md` "trashed original answers ERR_CONTRIBUTION_TARGET_GONE" — unreachable, proposals are cascade-deleted.
- `account_deletion.py` docstring "soft-deleted first".

## 7. Suggested order

1. Today: #1 roster erase (one line + test), #4 retention delete, #8 logo 500, #13 shortcut guard, `console.log` removal, advisory A08.
2. This week (security): see advisories A01, A02, A05, A06, A11, A15 and the quick parts of A03 and A08.
3. Data loss: #6 lock wipe (and advisory A09), #7 TABLE_ORDER, #9 import-as-copy ids, #10 resource commit order, #11 merge fields, #12 stale template, #14/#15 serialised saves + CAS on scores.
4. Design: see advisories A03, A04, A09, A12 (each needs a plan in `docs/dev/`).
5. Systemic cleanup PRs (one purpose each): `expected_updated_at` everywhere; `errorText`/`round2`/`examTotals`/`api_error`/`owner_may_share` keepers; file splits; reuse-map update; migrations' downgrades; i18n orphans.

## Slice reports

| File | Scope |
|---|---|
| F01-latex.md | lib/latex |
| F02-grading-scan.md | lib/grading, scan, qr, pdf |
| F03-exam-ui.md | components/exam, routes/exam |
| F04-grading-ui.md | components/grading, verify, manual-grading, scanning |
| F05-gradebook.md | gradebook, rubrics |
| F06-courses-participation.md | courses, participation, sheetUse, students, teams |
| F07-exercise-library.md | exercise library, editors, latex components |
| F08-security-core.md | crypto, db, stores, services, auth, unlock, security |
| F09-api-repos-archive.md | api, repositories, archive, export, gdpr, trash |
| F10-sharing-analytics.md | sharing, result page, analytics, stats, lms, layout-report |
| F11-shell-ui.md | ui, layout, settings, admin, root routes |
| F12-utils-examlib.md | utils, lib/exam, workers, small libs |
| F13-bridge.md | frontend/bridge (agent connector) |
| F14-i18n.md | i18n parity, orphans, hard-coded strings |
| B01-routers.md | backend/app/routers (endpoint table) |
| B02-sharing-services.md | sharing, contributions, trash, retention, deletion services |
| B03-auth-infra.md | auth, crypto, texrunner, mail, blob, config, middleware |
| B04-models-migrations.md | models, schemas, 94 migrations |
