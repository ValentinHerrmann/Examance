# Exam sharing and fork networks (issue #251)

Exams can be shared like exercises and criterion sheets: read-only, every account of the installation, gated by the `exercise_sharing` admin switch and the teacher's "Pause sharing". A fork can propose changes back to its parent's author (exam proposals, below). User guide: [sharing](../user/sharing.md#share-exam), [exam proposals](../user/sharing.md#exam-proposals).

## Forks

A copy of anything shared (exam, exercise group, criterion sheet) is a **fork**: an own, standalone item that may be shared again and syncs with its **direct parent** (a fork of a fork syncs with that fork, not the original).

| Kind | Parent (no FK) | Root fallback (no FK) | Synced at |
|---|---|---|---|
| Exam | `exams.copied_from_exam_id` | `exams.network_root_id` | `exams.synced_fingerprint` |
| Exercise group | `exercise_groups.source_group_id` | `exercise_groups.network_root_group_id` | per row `exercises.synced_fingerprint` |
| Criterion sheet | `criterion_sheets.copied_from_id` | `criterion_sheets.network_root_id` | `criterion_sheets.synced_fingerprint` |

- **Network** = the items sharing one root. `services/fork_network.py` (`effective_roots`) walks parent pointers while the parent row exists and falls back to the stored root when the chain is cut (a deleted middle). The root column is written only on the forking teacher's own new row (the parent's effective root at copy time); unlink sets parent and root to null, so the item becomes a root and its own forks follow it implicitly. Never write another account's row to keep a network together.
- **Own changes** = the fork's current fingerprint differs from its `synced_fingerprint` (exercise groups: any current row differs or a row without provenance was added). A merely stale fork (parent moved on) has no own changes.
- **Shared view**: one entry per network, headed by the root when it is shared with the viewer, else a placeholder "original no longer shared". Under it, flat, the shared forks with own changes ("forked from" the parent's e-mail, only when the parent is itself shared with the viewer; criterion sheets name nobody). Unchanged forks only count (`unchanged_forks`). When the head is a placeholder and no fork has own changes, the earliest-shared unchanged fork is offered as "last shared version". The grouping is `group_networks`, shared by `/exercises/shared`, `/criterion-sheets/shared` and `/exams/shared`.
- Duplicating own work (#121) makes a new root, as before.

## Isolation invariants

Nothing a teacher does changes another account's exams, exercises or sheets automatically.

1. Writes take only own rows (`get_exam_for_teacher`, `get_exercise_for_teacher`, `criterion_sheets.own_sheet`); foreign rows are read through the clauses in `services/exam_sharing.py`, `services/exercise_sharing.py`, `services/criterion_sheets.py`.
2. A foreign exercise is never linked into an exam (`_resolve_linkable_exercise`); copying an exam first forks its exercises into the copier's library.
3. Nothing propagates: a parent's edit, unshare or delete never touches a fork. A fork changes only when its owner runs "Update…": exercises get new versions (`next_version`, never a row an exam links), an exam is rewritten in place (own exam only).
4. Network membership and fingerprints of foreign rows are computed in memory, never backfilled.
5. Sharing an exam shares only the sharer's own exercise groups.
6. Exam resync never touches results: exercises with scores keep their row (`keep_exercise_ids`, computed by the browser in both storage modes; the server also keeps every link that has `exercise_scores`), a version with submissions is never deleted (`keep_version_ids` from the browser, since hybrid submissions live only there, plus server rows, trashed ones included), and one the parent no longer has keeps its links and MC groups untouched; version ids are updated in place (`scan_submissions.version_id`).
7. An exam proposal changes nothing until its author accepts it, and accepting writes only the author's rows: exercises only as new versions (`next_version`) or new own groups, the exam in place only through `rebuild_exam` (the same result rules as 6), or a new own exam. The contributor's fork is never touched.
8. A shared exam's preview reads only (`GET /exams/shared/{id}`, readable exercises and resources); nothing writes compile status, OMR pins, step checks or Dexie.

## Exams

- Columns on `exams`: `is_public`, `shared_at`, `share_asked_at`, `copied_from_exam_id`, `synced_fingerprint`, `network_root_id`; `teachers.share_new_exams` (null asks, true always shares, false never asks). Migration `0092_exam_sharing_forks`.
- `services/exam_sharing.py`: `shared_with_clause` (same owner gate as exercises), `EXAM_CONTENT_FIELDS` (a test classifies every `Exam` column), `exam_fingerprint` (content fields, versions, MC groups, links by position with each exercise's `content_fingerprint`, page breaks as positions, logo bytes; identical for an unchanged fork), copy, resync, unlink. The structure copy is `services/exam_copy.py` `clone_exam_structure`, shared with Duplicate.
- **What is shared**: everything an exam prints (teacher name, class, course text, date, logo included; the dialog says so). Never `course_id`, retention, favourite/archive state, step checks or anything result-related.
- **Sharing an exam** refuses code-withheld exercises (`ERR_EXAM_SHARE_WITHHELD`, lists them) and shares every own exercise group it links in the library too (`exercise_sharing.share_group`). Exercises added later are asked about each time (`askToShare(..., { force: true })`). Copied exercises in it are forks and shown like any other.
- **Reading**: `readable_clause` also admits exercises linked into an exam shared with the viewer (read only; never linkable).
- **Copy** (`POST /exams/shared/{id}/copy`): a new own exam (title kept, no course) whose exercises are own forks of the parent's linked rows, grouped by the parent's group; an own fork of the same source row that is unchanged since its sync is reused. Legacy exam-embedded rows become plain own rows.
- **Resync** (`GET /exams/{id}/resync-preview`, `POST /exams/{id}/resync`): header/layout, versions, MC groups, order, page breaks and the chosen exercises; reviewed fingerprint (`ERR_EXAM_SOURCE_CHANGED`), local edits only with `force` (`ERR_EXAM_LOCALLY_MODIFIED`), hand-merged LaTeX for taken exercises as `overrides` (such a row is always forked fresh, never reused). Always allowed, also after scanning; graded exercises are kept. The rebuild is `exam_sharing.rebuild_exam` over an `exam_copy.ExamStructure` (versions, MC groups, links and page breaks by key), shared with accepted exam proposals; `clone_exam_structure` (Duplicate, copy) builds through the same `apply_structure`.
- The share question is asked once on exam creation (`askToShareExam`).
- Trash hard-deletes the exam, which ends the share; restore brings it back (rows as captured), like exercises. Account deletion unshares.
- Agent connector: `library:shared` reaches list, read, copy and resync of shared exams, and lists and reads exam proposals; sharing, proposing and deciding stay the teacher's.

## Exam proposals

A fork with own changes (`sync-status` `proposable`: parent still shared, fork changed since its sync and different from the parent) can send picked parts to its **direct parent's** author. Model `exam_contributions` (migration `0093_exam_contributions`), service `services/exam_contributions.py`, router `routers/exam_contributions.py`.

- **Parts** (`GET /exams/{id}/proposable`, from `plan_resync`): title/header/layout with the structure (one take-or-leave part; offered when content fields, logo or structure differ), each exercise changed in the fork (`version`: targets the parent's row) and each exercise the fork added (`group`; one forked from the parent and later removed there is not offered back). Code-withheld rows are never offered.
- **Snapshot** (`POST /exams/{id}/contributions`): content fields as JSON, the logo choice (mode, bytes), the structure keyed by the parent's exercise ids or `p:<part id>` for added exercises, and per exercise a row of `exercise_contributions` with `exam_contribution_id` set (content and files, as for exercise proposals). Parts are never listed, read or decided through the exercise proposal endpoints (`exercise_contributions.STANDALONE`). A newer proposal from the same fork withdraws the older; the open-proposal limit and the throttled notice mail are those of exercise proposals.
- **Accept** (`POST /exam-contributions/{id}/accept`), the author's choice per proposal:
  - `in_place`: the taken parts are applied to the original through `rebuild_exam`; graded exercises (browser `keep_exercise_ids` plus server scores) keep their row and link, versions with submissions (`keep_version_ids` plus server rows) are never removed.
  - `new_exam`: a new own exam (retention and pseudonym version like a duplicate, no provenance) built from the original plus the taken parts; the original is untouched.
  - A taken `version` part becomes a new version of the row it changes (`resolve_base`; if that row is gone, version 1 in a new own group), a `group` part version 1 in a new own group; merged LaTeX per part. Without the header part the original's structure is used and added exercises are appended to its first version. Untaken parts are declined with the proposal. Only the author's rows are ever linked (`_mapper`); a legacy exam-embedded row is copied for a new exam (`exam_copy.own_row_for`).
- **Stale** (`base_fingerprint` ≠ the original's current fingerprint) warns but may still be accepted; a trashed or deleted original answers `ERR_CONTRIBUTION_TARGET_GONE`.
- **Decisions** claim through one conditional update (`exam_contributions._close`, 409 `ERR_CONTRIBUTION_DECIDED`) and clear the payload with the parts'. Reject and withdraw capture into the trash (`exam_contribution`, `snapshot_exam_contribution`); retention drops decided and stale pending ones like exercise proposals; the account export lists sent ones.

## Frontend

- API `lib/api/examSharing.ts`; exam records carry `isShared`, `sharedAt`, `shareAskedAt`, `copiedFromExamId` (`exam/examMapping.ts`).
- Shared views group by network with `components/forks/ForkNetworkList` over the pure `lib/sharing/forkNetwork.ts`; used by the exercise library, criterion sheets and `components/dashboard/SharedExamList` (the "Shared by others" tab of `/exams`: `FilterLayout` + `ListFilterPanel`, filtered in the browser over all loaded networks, a network kept whole when any member matches; cards like the library's shared cards).
- Exams reuse the library's sharing UI: per-card and exam-header buttons `components/sharing/SharingButtons` (Share/Stop sharing, Update, Propose changes when `proposable` and an `onPropose` is given, Unlink), the header `components/sharing/SharingMenu` `kind="exam"` (share/stop sharing all own exams through `ExamShareFlow.share`) and `components/sharing/SharingPauseBanner`; the pause itself is `lib/sharing/sharingPause.ts`, shared with the library.
- Share, stop sharing, update and unlink of exams: `components/exam/ExamShareFlow` (exam list, bulk bar, sharing menu, exam Overview header); the dialog is `ShareExerciseModal` with `kind="exam"`. Update: `components/exam/ExamResyncFlow` loads the diff and shows it in the library's `ResyncModal kind="exam"` (header row, merge editor per taken exercise, graded rows kept, removed rows with a remove box); it reads graded exercise ids through `scoreRepository` and scanned versions through `submissionRepository` (both storage modes), always sends them as kept, and sends hand-merged LaTeX as `overrides` only where it differs from the source.
- The share questions: `exercise-library/askToShare.ts` queues exercise and exam questions (`askToShareExam` on creation, `askToShareAdded` for own exercises added to a shared exam), shown by `ShareQuestionHost`; defaults in Settings via `ShareDefaultCard kind`.
- Preview of a shared exam: `grading/omrTemplatePrep.ts` `loadSharedExamCompileContext` (reads only `GET /exams/shared/{id}`, never Dexie, writes nothing), logo bytes via `latex/logo.ts` `sharedExamCompileLogo`; the server engine resolves the same logo for an exam shared with the viewer (`routers/compile.py` `_shared_logo_owner`).
- Connector: `bridge/tools/examSharing.ts` (no share/unshare tool; `exam_resync` refuses in hybrid mode, where the connector cannot see graded exercises).
- `ERR_EXAM_SHARE_WITHHELD` carries the exercise names as `detail.exercises` (`withheldNames`); the bulk endpoint returns the exams as `skipped_withheld`.
