# Backend conventions

Loads under `backend/`. Cross-cutting rules: root `CLAUDE.md`.

Python 3.12, FastAPI (async), SQLAlchemy 2.0, Alembic, PostgreSQL (asyncpg; psycopg2 sync fallback), Redis (rate limiting + login cooloff), argon2-cffi, PyJWT, slowapi, cryptography, py_webauthn, Click CLI. Deps: `uv`; a `pyproject.toml` dependency change needs `uv lock` in the same commit (CI and the image install only the lock, `docs/dev/ci_and_audit.md`).

- `app/main.py` → `create_app()`. Routers `auth, compile, exams, exercises, keys, mfa, webauthn, students, submissions, admin, user, integrations` (plus `training`, public `privacy`) under `/api/v1`; `/api/health`; docs `/api/docs`. `auth`, `admin`, `exercises` are packages (`auth/{session,recovery,registration}`, `admin/{users,domains,maintenance,features}`, `exercises/{library,sharing,resources}`); maintenance CLI in `app/cli_maintenance.py`. The server builds no exam LaTeX.
- Endpoint signatures take dependencies through the `Annotated` aliases in `app/dependencies.py` (`DB`, `CurrentTeacher`, `AdminTeacher`; a dependency consuming a path parameter is written inline in its router so Sonar can trace it) and let FastAPI read `response_model` from the return annotation (S8409/S8410).
- **Reuse map:** before writing a service, endpoint or helper, grep `docs/dev/reuse_map_backend.md`; add every new shared part there.
- Tests in `backend/tests/`: pytest + pytest-asyncio, aiosqlite in-memory, httpx AsyncClient. SQLite does not enforce foreign keys, so tests cannot observe cascades. Tests that log in use `tests/factors.py` (`sign_in`, `complete_login`, `complete_reset`), not `/auth/login` alone.
- Ruff `select = E,F,I,UP,S,B` (`E501` ignored: comments and docstrings are one line, code keeps 100 characters by hand) and mypy `strict = true`. Lint is a security control; keep new code passing both.
- Run mypy with the dev extras (`uvx -p 3.12 --with-editable ".[dev]" mypy app`, from `backend/`). Bare `mypy` reports ~187 spurious untyped-decorator errors, and without `[dev]` it disagrees with CI about `redis` stubs. Real baseline: zero errors.

## Environment

`backend/.env.example` → `backend/.env`. **The API lives on the frontend's site** (issue #198): `https://api.<frontend host>` or the build's `PUBLIC_API_URL`, which must share the frontend's registrable domain (cookies are `SameSite=Strict`). `FRONTEND_ORIGINS` (default: origin of `FRONTEND_URL`) is the one list CORS (`middleware/cors.py`), the origin guard (`is_allowed_origin`) and WebAuthn accept. Never add an origin pattern or wildcard fallback (credentialed cookies: every admitted origin could act as the teacher); only `ENVIRONMENT=development` admits loopback ports (`dev_origin_regex`). `WEBAUTHN_RP_ID`/`WEBAUTHN_LEGACY_RP_IDS`: `docs/hosting.md`, `docs/domain_move.md`.

## Authentication and the data key

Any change here touches auth/crypto: read `docs/data_flow_and_security.md` and `docs/breach_response_checklist.md` first. Details and the data-key rules: `docs/dev/session_key_wrap.md` "Server-side auth and data-key rules".

- **Sign-in is a passkey alone or two-of-three factors** (password, passkey, TOTP); the rule lives only in `app/services/auth_policy.py`. Never loosen the passkey's user verification, never let password/TOTP stand alone.
- `POST /auth/login` returns no session (`{status, satisfied, available}` + single-use `auth_pending` cookie). `available` only after a factor is proven; never add an endpoint answering "which factors does this email have" (account-existence oracle).
- One proven factor must never enrol another or rewrite key wraps (enrollment/envelope writes take only `full` and `enroll` scopes), and an account with its factors confirms one before it gets another or new backup codes (`step_up.confirm_factor_change`).
- An unapproved account (`approved_at` NULL) holds no token of any kind; `approved_at` has no default, every new `Teacher(...)` write path must set it.
- Admins hold no teaching data (issue #58): teaching endpoints depend on `get_teaching_teacher`, never bare `get_current_teacher`; no `/admin/*` endpoint returns another account's teaching data (exception: layout reports).
- Per-account features are decided only in `app/services/capabilities.py`; the Artemis relay answers upstream 401/403 as 400 `ERR_ARTEMIS_AUTH` (never 401) and other failures as 424 (never 502/504), and never logs or stores token, files or addresses (`docs/dev/result_sharing.md`).
- Agent tokens reach only routes in `services/agent_scopes.ROUTE_SCOPES`; never accepted by admin/pending/enroll dependencies (`docs/dev/agent_bridge.md`). Annotation layer writes are compare-and-set: 412 `ERR_ANNOTATIONS_CHANGED`, never 409.
- Removing a factor goes through `may_remove_factor`: never below two factors, never below the last key-capable one (TOTP is not).
- `POST /auth/refresh` rotates the refresh token; reuse of a revoked one is theft (`end_all_access`, commit before the 401). End an account's access only through `auth_session.end_all_access` (it deletes the rows; marking them revoked would make the next refresh of a signed-out device count as reuse; it sets `sessions_valid_from`, the mark every token is checked against). Before changing factors, password or key copies: `account_lock.lock_current`. Single-use markers are spent with `ephemeral_store.take`.
- Any server-side password write must call `invalidate_password_wrap`; credential IDs are decoded only with `schemas/binary.decode_credential_id`; `encryption_salt_b64` on student uploads carries the `key_id`; `sessionNonce` stays `getUserSessionNonce(email)`.
- Self-deletion only via the mailed single-use token; ownerless kept exercises (`teacher_id` NULL) are never visible to anyone. Login throttle is per account, capped, never escalated while locked (`docs/data_flow_and_security.md`).

## Gotchas

- **Errors**: raise `app.errors.api_error(status, detail, "ERR_...")`, never a bare `HTTPException`; a code needs en+de `errors.code.*` texts unless the server detail is the message (then use an untranslated code like `ERR_VALIDATION`); `tests/test_error_codes.py` only enforces `api_error` with an `ERR_` code.
- **A new audit action needs an `audit_action` enum member and a migration** (`ALTER TYPE audit_action ADD VALUE IF NOT EXISTS`, its `autocommit_block` before every other step so an interrupted run can be repeated, see `0100_sessions_valid_from.py`): SQLite accepts any string, Postgres answers 500. `tests/test_audit_actions.py` checks the literals.
- **Every migration needs a working `downgrade()`** (no-op where Postgres cannot undo): the shared preview rewinds other PRs' migrations with it; migrations run forward-only on deploy (`docs/deployment.md`).
- **A 500 has to carry CORS headers itself.** The global handler in `app/main.py` runs outside `CORSMiddleware` and echoes an allowlisted `Origin` (`is_allowed_origin`); do not remove it, or the real fault shows as a CORS error.
- **Sessions come only from the `DB` alias** (`Annotated[AsyncSession, DbDep]`, `DbDep = Depends(get_db, scope="function")` in `app/database.py`; a non-default `db: DB` goes before defaulted parameters): the commit must finish before the response, so never mix in a plain `Depends(get_db)` (`tests/test_refactor_contracts.py` checks every route). slowapi falls back to per-process memory when Redis is down.
- **`ephemeral_store` runs on the login path and must fail fast.** Keep the explicit connect/operation timeouts, the `asyncio.wait_for` outer bound and the circuit breaker (`Redis.from_url()` has no connect timeout; an unreachable Redis once hung every sign-in). Losing the store is safe by design.
- `Exercise` responses come from `ExerciseResponse.from_exercise` (exam-embedded via `services/exam_queries.py`); never `model_validate(exam, from_attributes=True)` (`Exam.exercises` would lazy-load). A fresh row's deferred `scan_ciphertext` must not be read (`has_scan`).
- `POST /exams` and `POST /exercises` are create-only (409 on a known id); re-queuing can never succeed, clients use `PATCH`.
- Absent `annotation_ciphertext_b64` means "don't touch"; deleting needs `clear_annotations: true`.
- Per-exercise scores live in `exercise_scores`, no plaintext `score` column by design (the client seals the payload).
- **TeX documents are untrusted**: start every TeX tool through `texrunner._run` (its box, `services/tex_box.py`), and never loosen the box, `latex-texlive/texmf.cnf` or the `latex.py` regex tripwire; the runner `services/texrunner.py` never imports `app.config`; never put a secret in a file the LaTeX worker can read (`docs/dev/latex.md`). The backend stays one uvicorn process (compile jobs live in memory).
- **Maintenance**: phase decided only by `services/maintenance.py`; teaching writes answer 503 in `get_teaching_teacher` (never a 4xx: the client queues 503); keep `python -m app.cli maintenance` stable (`docs/dev/maintenance_mode.md`).
- **Scans** only through `services/scan_storage.py`, moved only through `services/blob_migration.py`; a DB cascade that bypasses the trash calls `forget_scans_of_exams` (`docs/dev/storage_partitions.md`).
- **Pseudonym version mismatch** answers 422 `ERR_PSEUDONYM_VERSION`, never 409 (`docs/dev/pseudonym_hmac_and_aad.md`).
- **Exercise sharing** (`docs/dev/exercise_sharing.md`): never link a foreign exercise into an exam (cascades would strip another teacher's exam); reads decided only by `services/exercise_sharing.py`; a foreign row never returns `teacher_id`/`exam_id`.
- **Exam sharing and forks** (`docs/dev/exam_sharing.md`): reads of a foreign exam decided only by `services/exam_sharing.py`; network membership is computed in memory and never written to another account's row; nothing reaches a fork without its owner's explicit resync, and exam resync never touches results (graded links kept, versions with submissions never deleted).
- **Trash**: a new teacher delete captures into the trash first (`trash.Trash` + a `snapshot_*`), `?permanent=true` skips it (`docs/dev/trash.md`). Result shares and grading reviews: `docs/dev/result_sharing.md`, `docs/dev/grading_review.md` (uniform 404 and rate limit on public endpoints; shares never captured into the trash). Training donation: `docs/dev/training_donation.md`.
