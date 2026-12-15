# B02 — sharing, trash, retention and account services (backend/app/services)

Read-only deep review. Every file below was read completely, top to bottom. Callers were traced into routers where a finding depends on them (`routers/exams.py`, `routers/exercises/library.py`, `routers/exam_contributions.py`, `routers/result_shares.py`, `routers/user.py`, `dependencies.py`), and into models (FKs, deferred columns, unique constraints).

## Coverage

| File | Lines | Read |
|---|---|---|
| backend/app/services/trash.py | 986 | full |
| backend/app/services/exam_contributions.py | 721 | full |
| backend/app/services/exam_sharing.py | 705 | full |
| backend/app/services/exercise_sharing.py | 647 | full |
| backend/app/services/result_shares.py | 565 | full |
| backend/app/services/exercise_contributions.py | 376 | full |
| backend/app/services/team_signups.py | 354 | full |
| backend/app/services/exam_copy.py | 301 | full |
| backend/app/services/exam_queries.py | 266 | full |
| backend/app/services/exam_merge.py | 201 | full |
| backend/app/services/exam_merge_preview.py | 151 | full |
| backend/app/services/fork_network.py | 165 | full |
| backend/app/services/sealed_rows.py | 175 | full |
| backend/app/services/criterion_sheets.py | 131 | full |
| backend/app/services/contribution_views.py | 142 | full |
| backend/app/services/exam_versions.py | 135 | full |
| backend/app/services/shared_networks.py | 116 | full |
| backend/app/services/share_owner.py | 40 | full |
| backend/app/services/courses.py | 28 | full |
| backend/app/services/exam_statistics.py | 22 | full |
| backend/app/services/retention.py | 376 | full |
| backend/app/services/account_deletion.py | 198 | full |
| backend/app/services/account_export.py | 271 | full |

23 files, 7,072 lines. Docs read: docs/dev/trash.md, exam_sharing.md, exercise_sharing.md, statistics_snapshots.md, team_signup.md, result_sharing.md (server parts).

## Findings

### 1. HIGH · correctness / data loss · CONFIRMED (traced; no test covers it)
`backend/app/services/trash.py:63-85` (`TABLE_ORDER`) together with `restore` (`:769-776`) and `_attach_parents` (`:629-648`).
- **Defect:** `exam_exercises` comes before `exercises` in `TABLE_ORDER`, so a restored exercise's exam links are inserted before the exercise row exists.
- **Failure scenario:** a teacher deletes a library exercise that an exam links (`DELETE /exercises/{id}`). `snapshot_exercise` captures the `exercises` row, its resources, its `exam_exercises` links and its scores. On restore, the loop reaches `exam_exercises` first. `_attach_parents` finds no `exercises` row for the non-nullable PK/FK `exercise_id` and reports `parent_missing`. Only then is the exercise inserted. The exercise comes back but has silently left every exam it was in. The report shows "parent_missing", which is misleading because the parent is in the same entry. Scores restore fine because `exercise_scores` comes after `exercises`. The same applies to `exercise_resources`, whose placement is fine, but `exam_exercises` is not.
- **Fix:** order `courses, exams, exercises, exercise_resources, exam_versions, exam_mc_groups, exam_exercises, …`. `exercises.exam_id → exams` still comes first, and the delete order (the reverse) stays valid. Add the missing regression test: delete a linked exercise, restore it, and assert `GET /exams/{id}/exercises` lists it.

### 2. HIGH · correctness · CONFIRMED by code (runtime: no test exercises it)
`backend/app/services/exam_contributions.py:542` (`_set_logo`) and `backend/app/routers/exam_contributions.py:253-255` (logo download).
- **Defect:** `ExamContribution.logo_content` is `deferred=True` (`models/exam_contribution.py:43`), but both sites read `row.logo_content` on a row loaded with a plain `db.get(...)` in an `AsyncSession`. That attribute access triggers an implicit lazy load, which raises `MissingGreenlet`, so the request fails with a 500.
- **Failure scenario:** a contributor proposes the logo. The author accepts with the `logo` field ticked: `accept → _target_exam → _set_logo` returns a 500 and nothing is applied. Separately, the review dialog's inline logo (`GET /exam-contributions/{id}/logo`) also returns a 500. `tests/test_exam_contributions.py` has no logo case.
- **Fix:** load the column explicitly, either `select(ExamContribution).options(undefer(ExamContribution.logo_content))` in `_load_for_accept`/`load_for`, or `await db.refresh(row, ["logo_content"])` before use. Add an accept-with-logo test.

### 3. MEDIUM · data loss (another account's data) · CONFIRMED (FK traced)
`backend/app/routers/exams.py:551-558` (exam delete via `trash.snapshot_exam`, `trash.py:253-266`) and `backend/app/services/retention.py:326-334` (step 11).
- **Defect:** `exam_contributions.source_exam_id` is `ON DELETE CASCADE` (`models/exam_contribution.py:28`). `exam_contributions` is not in `TABLE_ORDER`, and no code handles it before `snap.delete` or before retention's `delete(Exam)`. The hard delete therefore erases every proposal other teachers sent to that exam, together with their exercise parts and files (`exercise_contributions.exam_contribution_id` CASCADE).
- **Failure scenario:**
  - An author trashes an exam with pending proposals, then restores it. The proposals are gone for good. Contributors see them vanish with no decision, and nothing was captured.
  - `docs/dev/exam_sharing.md` says "a trashed or deleted original answers `ERR_CONTRIBUTION_TARGET_GONE`". That path is unreachable after a trash delete, because the row no longer exists.
- **Fix:** decide on one policy. Either capture the pending `exam_contributions` (plus parts and part resources) into the exam's trash entry and restore them, or close them explicitly (`exam_contributions._close(..., "rejected")` with a note) before the delete so contributors see a decision. Then fix the doc sentence.

### 4. MEDIUM · data loss / order dependence · CONFIRMED
`backend/app/services/trash.py:781` (`restore` → `purge(db, items, restored=True)`).
- **Defect:** a restore purges every entry of the group, including rows it skipped as `parent_missing`. Their scan files are deleted after the commit, because `_still_referenced` finds no live row.
- **Failure scenario:** a teacher deletes a student (group 1), then deletes the exam (group 2, which no longer contains that student). Restoring group 1 first skips everything as `parent_missing` and erases the entry and its scans for good. Restoring group 2 and then group 1 would have recovered everything.
- This is inconsistent with the browser's local trash, which by design keeps `parent_missing` entries until their grace period ends (`docs/dev/trash.md`, "Hybrid mode").
- **Fix:** keep entries (or the subset of rows) that were skipped with `parent_missing`/`pseudonym_changed` until `purge_after`. At minimum, keep the entry when nothing of it was restored.

### 5. MEDIUM · correctness (restore loses files) · CONFIRMED
`backend/app/services/exam_copy.py:264-282` (`own_row_for`). Callers: `routers/exams.py:392` (Duplicate) and `exam_contributions._mapper:700` (accept as a new exam).
- **Defect:** the copy of a legacy exam-embedded exercise copies a hand-picked field list but never its `exercise_resources`, and it drops `grade`, `subject` and `variant_key`.
- **Failure scenario:** duplicating a legacy exam whose embedded exercise has an image produces an exam that no longer compiles (missing file). The same happens when accepting an exam proposal "as new exam".
- **Fix (reuse):** build the row through `exercise_sharing.content_of(ex)` and call `exercise_sharing.copy_resources(ex.id, row.id, db)`, as `ExerciseForker.fork` already does. Do not keep a second field list.

6. **medium** — Security/privacy finding, tracked in a private security advisory (A10).

### 7. MEDIUM-LOW · correctness / doc mismatch · CONFIRMED (code) / PLAUSIBLE (impact)
`backend/app/services/exam_sharing.py:559-578` (`_pair_versions`) versus `docs/dev/exam_sharing.md` invariant 6 ("server rows, trashed ones included").
- **Defect 1:** the server counts only live `scan_submissions.version_id`, so trashed submissions do not protect their version.
- **Defect 2:** a submission with `version_id IS NULL` belongs to the first version (the browser maps it so in `lib/exam/resultsInUse.ts`), but on the server it only adds `None` to the set and protects nothing.
- **Failure scenario:**
  - A resync or in-place accept drops a version while one of its submissions sits in the trash. Restoring that submission takes the `detached` path (nullable FK cleared), and the paper is then graded against the first version.
  - Callers that send no `keep_version_ids` (agent connector in all-server mode) can drop the first version even though legacy NULL-version submissions belong to it.
- **Fix:** add the version ids from trash payloads of this exam (or store them in the entry label) and map NULL to the first version, as the browser does. Alternatively, correct the doc.

8. **low-medium** — Security/privacy finding, tracked in a private security advisory (A15).

### 9. LOW · correctness · PLAUSIBLE
`backend/app/services/exam_sharing.py:592-618` (`rebuild_exam`).
- **Defect:** graded links that the structure drops are re-added with only `(version_id, exercise_id, order_index)`, losing their `mc_group_id` and `sub_index`. This happens in a rebuilt version, typically single-version legacy exams whose submissions carry `version_id NULL`. The old `order_index` can also collide with the new numbering.
- **Failure scenario:** after an update, a graded MC exercise leaves its MC block, so the printed layout and OMR template change for an already scanned exam.
- **Fix:** keep the old link's `mc_group_id` (when that group survives) and `sub_index`, or treat a version holding graded links as kept.

10. **low** — Security/privacy finding, tracked in a private security advisory (A10).

### 11. LOW · performance / memory · CONFIRMED
`backend/app/services/retention.py:217` and `account_deletion.py:176-178`.
- **Defect:** `select(TrashItem)` loads every expired entry's full zlib payload (whole exams with annotation ciphertext) into memory, although `purge` needs only `id`, `kind`, `exam_id` and `blob_refs`.
- **Fix:** `.options(defer(TrashItem.payload))`, as `_purge_matching` already does.
- **Related:** `_still_referenced` (`trash.py:793-799`) reads every trash entry's `blob_refs` of every account on every purge and restore. Narrowing it to `TrashItem.blob_refs` that overlap `refs` is not expressible on JSON portably, so consider at least a per-call cache in retention.

### 12. LOW · performance · CONFIRMED
`backend/app/services/contribution_views.py:69-76`.
- **Defect:** `contrib.staleness` runs per pending incoming row (`resolve_base` plus `resource_digests`: 2-3 queries per row). This contradicts the docstring ("one query per lookup kind rather than per row"). A proposals tab with many pending proposals costs O(n) round trips.
- **Fix:** batch the bases and digests.

### 13. LOW · misleading behaviour · CONFIRMED
`backend/app/services/account_deletion.py:1`, `138-165`, `191`.
- **Defect:** the code "soft-deletes students first (grace period)" and returns `retention_until`, but `db.delete(teacher)` in the same transaction cascades exams, identities and submissions immediately (`Exam.teacher_id` ON DELETE CASCADE).
- **Impact:** the updates are dead work, and the `retention_until` returned to the admin/holder UI promises a grace period that does not exist. Erasure is faster than stated, so privacy is not harmed.
- **Fix:** drop the soft-delete updates and the field, or document "erased immediately".

### 14. LOW · race · PLAUSIBLE
`backend/app/services/exam_contributions.py:496-518` (`_accept_part` → `next_version(base)`).
- **Defect:** an exam-proposal accept versions an exercise without taking the group lock, while `exercise_contributions.accept`, the editor and resync lock the group (`with_for_update`).
- **Failure scenario:** a concurrent exercise-proposal accept or editor save on the same variant can leave two `is_current` rows.
- **Fix:** lock the target group (`plan_group(..., lock=True)` or `db.get(ExerciseGroup, …, with_for_update=True)`) before `resolve_base`.

### 15. LOW · correctness · PLAUSIBLE
`backend/app/services/exam_versions.py:261-274` (`replace_versions`).
- **Defect:** label changes are written row by row against the non-deferrable `uq_exam_versions_label`. A swap (A↔B) hits an IntegrityError, which is answered "A version with this id already exists" (a wrong message).
- **Related:** the "version holds results" rule differs from `exam_sharing._pair_versions`: this one ignores soft-deleted and trashed rows, that one counts soft-deleted ones. Make one helper the keeper.

### 16. LOW · correctness · PLAUSIBLE
`backend/app/services/exam_merge.py:101` (`_insert`).
- **Defect:** the loop iterates a `set` of version keys. String hash randomisation makes the order differ between processes. When two of *other*'s versions map to the same base version, insert positions depend on that order.
- **Failure scenario:** a preview and the later apply (after a restart) can place an inserted exercise differently.
- **Fix:** iterate `dict.fromkeys(...)` in sorted version order.

### 17. LOW · performance · PLAUSIBLE
`backend/app/services/exam_merge.py:141`, `145`, `191`, `199`.
- **Defect:** `copy.deepcopy(structure)` also deep-copies `ExamStructure.exercises`, which holds attached SQLAlchemy `Exercise` instances (with `_sa_instance_state` and loaded relationships). The copies are discarded right away (`out.exercises` is reassigned).
- **Fix:** deep-copy only versions, groups and links, e.g. `dataclasses.replace(s, versions=deepcopy(s.versions), …, exercises=dict(s.exercises))`.

### 18. LOW · correctness · CONFIRMED
`backend/app/services/criterion_sheets.py:296-306` (`resync`).
- **Defect:** unlike exercise and exam resync, it takes no reviewed fingerprint. If the source changes between the teacher's preview and the click, unseen content is taken.
- **Fix:** accept the reviewed source fingerprint and answer 409 on mismatch, like `ResyncConflict`.

### 19. NIT · misleading docstring · CONFIRMED
`backend/app/services/criterion_sheets.py:40` says "never a copy", but forks may be shared since #251 and the clause has no `copied_from_id IS NULL` condition. Fix the docstring.

### 20. NIT · reuse · CONFIRMED
- `getattr(res, "rowcount", 0)` in `exam_contributions._close:421`, `exercise_contributions._close:212` and `team_signups._spend_code:316` bypasses the keeper `services/tokens.rowcount` (used by trash, courses and account_deletion).
- `exam_contributions` re-declares `_not_found`/`_decided`, and both contribution services declare an identical `Staleness` dataclass. Import them from `exercise_contributions`.
- `exam_copy.own_row_for` hand-lists content fields instead of `content_of` (see finding 5).

### 21. NIT · quality
- `shared_networks.criterion_sheet_view:111` passes `updated_at` as "shared_at", so "earliest-shared unchanged fork" is really "least recently edited".
- `trash.py:490-493` has a stray triple blank line.

## Clean

- **Visibility fails closed.** All three `shared_with_clause`s (exam, exercise, criterion sheet) return `false()` when the viewer's switch is off. They check the owner's switch, approval and pause in a correlated subquery, exclude own rows, and exclude soft-deleted exams. The exercise clause also excludes ownerless kept rows, non-current rows, withheld rows and legacy embedded rows.
  - `readable_clause` is used only by read dependencies (`get_readable_exercise`, `exercise_resource_store`).
  - `plan_resync`, `shared_group_rows`, `_load_plan_inputs` and `update_available` read foreign rows only through the clauses.
  - Foreign rows are never written: `_mark_synced` writes own rows only, and `resource_digests` hashes in memory.
- **Links and accepts write own rows only.** `ExerciseForker`, `_mapper` (`own.teacher_id == owner.id`), `resolve_base` (owner check on both paths) and `exercise_contributions.accept` (group owner check plus lock) never link or version another account's row.
- **Fork networks.** `load_nodes` is depth-bounded (64). `effective_root` detects cycles and falls back to the stored root on a cut chain. Roots are written only on the new own row. `forked_from_email` is shown only when the parent is itself shared with the viewer.
- **Proposal decisions.** One conditional `UPDATE … WHERE status='pending'` claims each decision (both services). A lost race rolls back the loser's rows. The original exam is locked during accept. Pick/choice validation rejects parts that were not offered (`_check_pick`, `_load_for_accept`).
- **Tokens and lookups.**
  - Result-share and sign-up lookups compare SHA-256 hashes with `hmac.compare_digest`, check expiry, and answer a uniform 404. Sign-up also checks the owner's `allow_student_signup`.
  - The share link hash is immutable (`ERR_SHARE_LINK_MISMATCH`, constant-time).
  - The account-deletion token is high-entropy, hashed, expiring and single use (`claim_deletion_request` deletes it with a rowcount check).
  - One-time sign-up codes are spent by a conditional delete. Claims rely on the PK under races.
- **Blob lifecycle.**
  - Result-share files are deleted after commit on replace, revoke, expiry, exam drop and course drop. They get a fresh ref per write (`put_sync` random suffix), so the old file and the new file never clash.
  - The orphan sweeps treat trash `blob_refs` as referenced.
  - Account deletion forgets scans and share files of all its exams and courses, and purges its trash (files included) before the cascade.
  - Retention step 11 detaches legacy exercises, forgets scans, share files and statistics, then deletes.
- **Retention coverage.** Expired exams (soft, then hard), student/submission grace, audit, training samples, registration and deletion links, stale pending accounts (no data), exercise and exam proposals (parts first), layout reports, refresh/reset/agent tokens, trash, result shares, sign-up links and delivery statuses are all covered. The whole run is one transaction, and file deletes happen after the commit.
- **Account deletion cascade.**
  - Refresh/agent/WebAuthn/MFA/reset tokens, trash, statistics, courses, sign-ups and deliveries all cascade on `teacher_id`.
  - Kept exercises are made ownerless, unshared and ungrouped before the cascade, and stay invisible: `shared_with_clause` checks `teacher_id IS NOT NULL`, and `in_shared_exam` cannot match because the account's exams are gone.
  - `ensure_not_last_admin` locks the admin rows.
- **Trash internals.**
  - `Snapshot.delete` removes exactly the captured rows in chunks.
  - Fills refill only while the row is still empty.
  - Undoing a version promotion runs under the group lock.
  - The `pseudonym_changed` check works.
  - The `server_results` gate covers result tables and sealed course details.
  - Roster-student erasure strips the student's rows from shared course and grade-item entries.
- **`sealed_rows.upsert_sealed`.** A foreign row or changed keys answers 404, never a move. Compare-and-set answers 412. A first-write clash answers 409 or 412 as documented.
- **`exam_queries`.** Grouped counts (no N+1). `find_own_exam` excludes soft-deleted exams. The legacy fallback applies only to exams without junction rows.
