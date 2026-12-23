# Backend reuse map

Before writing a service, endpoint or helper, grep this file; add every new shared part here. Policy: root CLAUDE.md "How we build".

## Request plumbing

- Dependency aliases (`DB`, `CurrentTeacher`, `TeachingTeacher`, `AdminTeacher`, `PendingTeacher`) → `app/dependencies.py`; never a second alias set. A sealed row an agent token may write records it with `agent_write_time(request)`.
- Every HTTP error (status, English detail, stable `ERR_*` code the frontend translates, optional extra headers) → `app/errors.py` `api_error`; never a bare `HTTPException(...)` (`tests/test_error_codes.py` checks); a new code needs `errors.code.*` texts in en and de (`frontend/src/lib/i18n/*/errors.ts`). Sealed-row 404/409/412 and per-feature `not_found()` wrappers sit on top of it.
- Public maintenance status body → `services/maintenance_status.py` `status_of`; account LaTeX package list body → `services/account_latex_packages.py`; per-account feature switches (users and allowed domains) → `services/account_features.py`. Routers never import routers.
- Sessions (issue a session after a completed sign-in) → `services/auth_session.py` `issue_session`; ending all of an account's sessions and agent tokens → `end_all_access` (take `services/account_lock.py` `lock_account` before other writes; `lock_current` in a signed-in request that changes factors, password or key copies). Clearing an account's factors for it → `services/factor_reset.py` `reset_factors`.
- Counters, daily quotas, single-use markers → `services/ephemeral_store.py` (`incr`, `reserve_daily_quota`, `take`); never get-then-delete for a single-use marker.
- A route limit per account instead of per address → `@limiter.limit(..., key_func=account_key)` (`middleware/rate_limit.py`).
- Base64 → `schemas/binary.py` (`encode_b64`, `encode_b64_or_none`, `strict_b64decode`, `decode_b64`); a sealed `payload_ciphertext_b64`/`payload_iv_b64` pair with its 422/413 size rules → `decode_sealed_payload`.
- SHA-256 hex of a token, key or content (`sha256_hex`), naive SQLite timestamps as UTC (`aware`, None stays None), affected rows of a DML result (`rowcount`) → `services/tokens.py` (issue #489); never `hashlib.sha256(...).hexdigest()` or `getattr(res, "rowcount", 0)` inline.
- Notice mails without extra state (registrations, layout reports, proposals): the quiet-period throttle `announced_recently` and the approved admins' `admin_addresses` → `services/notice_throttle.py`.
- Audit entries and the client IP → `services/audit.py` (`log`, `client_ip`).
- Password hashing and verification → `services/crypto.py`; in a request always the `_async` variants (`hash_password_async`, `verify_password_async`, Argon2 runs off the event loop), `hash_ip` for audit addresses. Keys derived from `SECRET_KEY` → `services/mfa_secret.derive_key(label)`, one label per use.
- Token encode/decode with algorithm pinning (access, refresh, pending) → `services/jwt.py` (`create_access_token`, `create_refresh_token`, `decode_token`); never `jwt.encode` inline.
- Second factors → TOTP and backup codes only through `services/mfa.py` (the one caller of the secret boundary); which factors an account has, and the two-factor rule → `services/auth_policy.py`; confirming a factor again for a sensitive action → `services/step_up.py` `confirm_factor`, `confirm_second_factor` where the password is not enough, `confirm_factor_change` before a factor is added (failures count toward the throttle); the request field → `schemas/step_up.py` `FactorConfirmation`.
- Per-account sign-in lockout → `services/login_throttle.py` (`assert_not_locked`, `register_failure`, `register_success`); single-use sign-in tokens → `services/pending_token.py`.
- Agent tokens (issue #361) → `services/agent_tokens.py` (`mint`, `authenticate`, `effective_scopes`); never log a token or part of it.
- Per-exam pseudonym version guard and the SHA-256 to HMAC rename → `services/pseudonyms.py` (`require_pseudonym_version`, `rekey`).
- Large blobs on disk or an rclone mount → `services/blob_store.py` (`put`, `get`, `delete_sync`; the DB keeps the relative ref; `docs/dev/storage_partitions.md`); scans go through `scan_storage.py` on top of it.
- Uploads → `services/blob_validation.check_upload`.
- A cached value that is expensive to build and read from threads (manifests walked on first use) → `services/locked_cache.py` `locked_cache` (`lru_cache` plus a lock, so a cold burst builds it once); blocking file work in async code whose cleanup must not race it on cancellation → `services/texrunner.py` `_to_thread_settled`.
- Artemis calls → only `services/artemis.py` (allow-listed hosts, `_get_json` for reads: `list_students`, `list_quizzes`, `exercise_scores`); reads go on `routers/integrations.py` `read_router` (no `result_delivery` switch), sends on `router` (`docs/dev/result_sharing.md`).
- Code shared by Alembic migrations (e.g. stripping a dropped table's rows from trash payloads: `strip_trash`, `without_tables`) → `app/migration_helpers.py`; frozen, released migrations depend on it, so add functions, never change one (issue #481).
- Feature gates (per-account switches) → `services/capabilities.py`; a results write → `require_server_results_writable` there (`docs/dev/storage_modes.md`); admin-blocked app modules (#219) → `ensure_module` / `require_module` there, catalogue and teacher choices in `services/app_modules.py` (`docs/dev/app_modules.md`).

## Ownership and responses

- Own-exam and own-exercise lookups → `services/exam_queries.py` (`find_own_exam`, `find_own_exercise`); issue #299, `docs/dev/helper_consolidation.md`.
- Exercise responses → `ExerciseResponse.from_exercise` and `services/exam_queries.py`; exercise content → `content_of` / `EXERCISE_CONTENT_FIELDS`.
- Exam overviews (issue #414) → `GET /exams/summaries`, `exam_queries.load_exam_summaries` (`ExamSummaryResponse`: `ExamFields` plus grouped counts, one query per count); never `load_exam_responses` for a list that needs no LaTeX or exercises.

## Storage, trash, statistics

- Scans → `services/scan_storage.py` (rows checked against the store by `services/blob_audit.py`, `cli.py check-blobs`); raw bytes to the client through `GET .../submissions/{sub_id}/scan` (`SEALED_MEDIA_TYPE`, which GZip skips, IV in `SCAN_IV_HEADER`).
- Deletes and their restore → `services/trash.py` (`TrashScope`/`Trash` dependency, `restore`, `purge`, `rewrite_entry` to change a kept entry, `purge_copies` for a permanent delete, `id_reserved` for creates with a client-chosen id) and `services/trash_snapshots.py` (`Snapshot`, `snapshot_*`, `*_label`, `TABLE_ORDER`).
- A write that may have waited while a person was erased → `services/erasures.py` (`require_not_erased`, `require_seen`; the erasure calls `begin` and `record`).
- Exam statistics (issue #238) → erased only through `services/exam_statistics.forget_exams` when an exam goes for good; never on a results purge or a trash restore.

## Courses, gradebook, criterion sheets, participation

- Courses, persistent students, enrolments (issue #374) → `routers/courses.py`, `find_own_course`, `services/courses.py` (`purge_server_roster` also erases the gradebook and the participation notes); `docs/dev/courses.md`.
- Sealed rows keyed by client ids (roster, gradebook) → upsert only through `services/sealed_rows.py` (`upsert_sealed`, 409s through `flush_or_conflict`, `own_course`, `own_student`); pass a `clash` wherever two first writes of one id can race (grade items), or the insert clash is a 500. Rows keyed by a natural pair whose racing first write should update the winner (scores, grading reviews, student identities) insert through `insert_or_winner`.
- Gradebook (issue #375) → `routers/gradebook.py` (`grade_items`, `grade_entries`); `docs/dev/gradebook.md`.
- Criterion sheets (issue #387, plaintext library) → `routers/criterion_sheets.py`, `services/criterion_sheets.py` (`own_sheet`, `shared_with_clause`, `copy_of`, `resync`); `docs/dev/criterion_sheets.md`.
- Whether a shared row's owner may share (approved, switch on, not paused; exercises, exams, criterion sheets) → `exercise_sharing.owner_may_share(<Model>.teacher_id)`; never a second subquery.
- Fork networks of shared items (issue #251) → `services/fork_network.py` (`Columns`, `load_nodes`, `effective_root`, `group_networks`, `placements`; computed in memory, never written to foreign rows); the shared views of groups and sheets → `services/shared_networks.py` (`exercise_group_view`, `criterion_sheet_view`); `docs/dev/exam_sharing.md`.
- Copying an exam's structure (versions, MC groups, links, page breaks, logo) → `services/exam_copy.py` `clone_exam_structure` (duplicate, shared-exam copy), built through `structure_of` + `apply_structure` over an id-free `ExamStructure` (also stored by exam proposals); a row an exam may link → `own_row_for` (copies a legacy exam-embedded row with its files); graded links a rebuild dropped → `relink_kept`; header fields `EXAM_HEADER_FIELDS`. Which versions hold results (never dropped) → `services/exam_versions.py` `versions_with_results`.
- Rebuilding an exam from a structure without touching results (graded links kept, versions with submissions kept) → `exam_resync.rebuild_exam` (resync and accepted exam proposals); taking content fields → `exam_resync.take_header`.
- Merging two exam structures or content fields part by part (order, versions, MC blocks, page breaks, additions, removals) → `services/exam_merge.py` (`merge_structure`, `merge_fields`, `rekey`, `without`, `structure_differs`); the merged result as a printable exam for a compiled preview, writing nothing → `services/exam_merge_preview.py` (`build_preview`, `resync_preview`).
- Exam proposals (issue #251) → `services/exam_contributions.py` (`proposable`, `submit`, `decide_without_merge`), accepting → `services/exam_contribution_accept.py` (`accept`, `accept_preview`), router `routers/exam_contributions.py`; proposal read models (summaries, part detail) → `services/contribution_views.py`. Shared by both proposal kinds in `services/exercise_contributions.py`: `not_found`, `decided`, `Staleness`. Staleness of many proposals at once → `exercise_contributions.staleness_many`.
- Exam sharing (issue #251) → `services/exam_sharing.py` (`shared_with_clause`, `exam_fingerprint`, `fork_exam`, `ExerciseForker`), resync → `services/exam_resync.py` (`plan_resync`/`apply_resync`, `rebuild_exam`), exercise group resync → `services/exercise_resync.py` (`plan_groups`/`apply_resync`), router `routers/exam_sharing.py` (registered before `exams`); sharing one exercise group → `exercise_sharing.share_group`.
- Room layouts of seating plans → `routers/rooms.py` (`/rooms`, plaintext list in `teachers.room_layouts`, per-room upsert under `with_for_update`); account-level JSON settings follow `routers/layout_templates.py`.
- Participation notes (issue #389) → `routers/participation.py` (`participation_notes`, permanent delete only); 412 `ERR_SEALED_ROW_STALE` compare-and-set through `upsert_sealed(expected_updated_at=)`, a racing first write answers 412 too through `stale_clash=True`; `docs/dev/participation.md`.

## Result sharing and delivery

- Team sign-up links (issue #434) → `services/team_signups.py`, the only reader/writer of `team_signup_*`.
- Students' result links → `services/result_shares.py`, the only reader/writer of `result_shares` and the `shares` blob kind (issue #207); unanswered objections per exam → `open_objection_counts` (the client sidebar's rule); live replies without `reply_complete` → `unflagged_reply_counts`.
- Anonymous error reports of the public student pages → `routers/client_reports.py` (log line only, nothing stored; `docs/dev/result_sharing.md` "Student page").
- Whose link or delivery (an exam, or a criterion-sheet use of a course, #427) → `services/share_owner.py` `ShareOwner` (`where`, `columns`, `audit_target`); never filter `exam_id` alone in those services. The teacher's sheet use from the path → `services/sheet_owner.py` `SheetOwner` (sheet shares and team sign-ups).
- A public link's lookup secret (result shares, sign-up links) → `result_shares.by_lookup` (None for every miss; the caller answers its uniform 404).
- Delivery statuses → `services/result_deliveries.py`; result mailbox sending identity `email.result_sender()`, bounces `services/bounces.py` (issue #221). Never store or log an address or bounce text.

## LaTeX

- LaTeX compile and wrapper → `services/latex.py`, `services/compile_jobs.py`; the `latex-assets` directory → `texrunner.ASSETS_DIR`; starting any tool on a document from outside → `texrunner._run`, which puts it into `services/tex_box.py`.
- TeX `%` comments (masked keeping offsets, or one line's comment start) → `services/latex_comments.py` `mask_comments` / `comment_start`; the frontend keeper is `mapComments`.
