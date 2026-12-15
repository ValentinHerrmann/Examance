# B04 review: backend models, schemas, alembic migrations

## Coverage
Read completely: all 40 files in `backend/app/models/` (~1.9k lines incl. `__init__.py`, `audit_log.py` read to line 60 then tail; the enum list is tripwire-tested), all 33 files in `backend/app/schemas/` (~3.5k lines), all 94 migrations `backend/alembic/versions/` (4885 lines, upgrade and downgrade each), `alembic/env.py`. Cross-checked against `middleware/body_limit.py`, `services/team_signups.py`, `services/key_envelope.py`, `routers/exam_sharing.py`, `docs/data_flow_and_security.md`.
Already known by coordinator (not repeated): 0008 downgrade, enum ADD VALUE downgrades, exam_contributions.source_exam_id CASCADE, ExamContribution.logo_content deferred (MissingGreenlet).

## Findings

1. **medium** — Security/privacy finding, tracked in a private security advisory (A15).

2. **medium** — Security/privacy finding, tracked in a private security advisory (A15).

3. **medium** — Security/privacy finding, tracked in a private security advisory (A04).

4. **medium · performance · CONFIRMED** - missing indexes:
   - `exercises.copied_from_exercise_id` (model exercise.py:46, migration 0030): queried with `.in_(ids)` in `services/exam_sharing.py:252,412,631` on every exam fork/resync/sync-status; seq scan on the largest teaching table. (`exams.copied_from_exam_id` and `exercise_groups.source_group_id` do have indexes, so this is an inconsistency.)
   - `audit_logs.created_at` (audit_log.py): retention delete (`retention.py:152`), admin list `ORDER BY created_at DESC OFFSET/LIMIT` (`admin/users.py:360`) and account export sort all scan/sort the whole table; the audit table only grows within the retention window. Add index.
   - `criterion_sheets.copied_from_id` and no partial `is_public` index (exams and exercises have `ix_*_shared`); shared-sheet listing scans per request.
   - `refresh_tokens.expires_at`, `password_reset_tokens.expires_at`, `registration_requests.expires_at`, `exercise_contributions.created_at/decided_at`, `result_deliveries` retention columns: retention sweeps filter on them without index (low; tables are small).

5. **medium · correctness (migration downgrade) · CONFIRMED** - downgrades that fail or lose data on real rows, relevant because the shared preview rewinds:
   - 0003 `alter_column exercises.exam_id nullable=False` fails once any library exercise (exam_id NULL) exists.
   - 0093 downgrade deletes all `exercise_contributions` with `exam_contribution_id` or `source_group_id IS NULL` (destroys other users' pending proposals; not just exam ones) before re-tightening NOT NULL.
   - 0079 downgrade deletes `exam_exercises` of versions B-D/N but leaves those versions' `exam_mc_groups` behind (version_id column dropped) as orphan groups with no members; also scan_submissions lose the version link.
   - 0038 downgrade moves every scan blob back into the DB (possibly GBs, inside one rewind) - no size guard.
   - 0059/0060 downgrades are lossy: `print_mode='copies'` is not written back into `step_checks.printPlan.mode`; `paper_style`, `extra_pages` dropped; `sticker_spots` a3/leaf collapse to `sheet_stickers=true`. 0069 downgrade re-adds `exams.latex_packages` empty (upgrade destroyed the values). 0010 downgrade is lossy for whitespace ("10 b" -> "10b").
   Fix suggestion: guard 0003 with a `DELETE/UPDATE` or skip, scope 0093's second DELETE to the exam parts, delete orphaned mc groups in 0079.

6. **low · quality/robustness · CONFIRMED** - 0038 imports `app.config.settings` and `app.services.blob_migration.move_scans` at module level. Any later refactor/rename of `move_scans` breaks `alembic upgrade` from scratch and `alembic heads` (0034 already hides its settings import in a function for exactly that reason). Inline a frozen copy of the logic or import lazily inside `upgrade()`.

7. **low · reuse · CONFIRMED** - `_without_tables` and `_strip_trash` (~35 lines) are copy-pasted verbatim between `0082_gradebook.py` and `0085_participation_notes.py`; migrations are frozen so it is harmless, but a new one will be the third copy. Move to a shared `alembic/_trash_helpers.py` (not a version file) for future use.

8. **low** — Security/privacy finding, tracked in a private security advisory (A15).

9. **low** — Security/privacy finding, tracked in a private security advisory (A13).

10. **low** — Security/privacy finding, tracked in a private security advisory (A08).

11. **low · correctness · CONFIRMED** - `MfaBackupCodesResponse` comment ("Only Argon2id hashes are stored") and migration 0018 comment contradict `MfaBackupCode` docstring (keyed digest, legacy Argon2id). Fix comment.

12. **low · quality · CONFIRMED** - `maintenance_window` (0039, model) comment says "Always 1" but no `CHECK (id = 1)`; a second row from raw SQL (the backup service writes with plain SQL) would make `get one` ambiguous. Add the check.

13. **low · migration determinism · CONFIRMED** - 0026/0027 read `latex-assets/img/logo_mtg.pdf` from disk and silently skip the backfill/delete when the file is not found, so the resulting data differs by environment (image layout, cwd). Fail loudly or embed the intended behaviour as SQL.

14. **nit** - 0001 creates both `unique=True` column and `ix_teachers_email` unique index (b05e dropped the constraint, fine); `grading_reviews` has `ix_grading_reviews_submission_id` redundant with unique `uq_grading_review_submission` (0066, model index=True too); `exam_exercises.exam_id` index was dropped by b05e and only recreated in 0079 (gap benign); `ResultShare.id` and `TeamSignupLink.id` have no `default=uuid4` by design (client minted); `Exercise.is_current`/`version` unused-looking columns have no index.

## Plaintext vs ciphertext (compare docs/data_flow_and_security.md)
Matches docs: `scan_submissions.total_score` plaintext (documented line 308/324); exam/exercise LaTeX, `grading_key`, `step_checks`, resources, logos plaintext (documented); `courses.title` plaintext (documented); `exams.klasse/course/grade/lehrernachname` plaintext teaching metadata (teacher surname = personal data of the teacher; mention in docs if absent); `result_deliveries` stores pseudonym, channel, status and SMTP code only, no address; `audit_logs.teacher_email` plaintext with retention; `registration_requests.email`, `teachers.email` plaintext. All student/roster/grade/participation/score/review/statistics/OMR-pin payloads are ciphertext columns with IV and key_id. No undocumented plaintext personal column found. `trash_items.payload` is zlib JSON of whole rows (ciphertext stays ciphertext; plaintext titles remain) as documented.

## Clean
- FK cascades: all teacher-owned tables cascade from `teachers`; audit_logs and maintenance_window SET NULL (intended); mc group members SET NULL; exercise_group SET NULL; courses SET NULL on exams; no-FK provenance columns (copied_from*, network_root*, from_exam_id, result_*_id, statistics.exam_id) are documented and deliberate. Composite FK scan_submissions->student_identities has ON UPDATE CASCADE (0048) and an index on each side.
- Idempotency uniques present: exercise_scores pair, grading_reviews submission, omr_template_pins (exam, layout), result_shares/deliveries (exam or course scope, XOR check constraint), course_enrolments, grade_entries, exam_versions (exam, label), team claims PK.
- Enum handling: ADD VALUE migrations use `autocommit_block`, `IF NOT EXISTS`, Postgres-guarded; model enum list matches the migrations I traced (tripwire test exists).
- Migrations 0013, 0034, 0067, 0079-0082, 0089, 0092 upgrades are data-safe and tested logic; 0041, 0054, 0071 are idempotent for preview history; 0013 downgrade fails loudly rather than deleting identities.
- Secrets: agent/reset/registration tokens stored as SHA-256; TOTP secret encrypted under SECRET_KEY; no token or ciphertext in `__repr__` (logo, resource, latex schemas redact).
- Response schemas for shared items (`SharedExerciseResponse`, `SharedExamSummary`, `SharedCriterionSheet`) carry no owner id, course or retention.
