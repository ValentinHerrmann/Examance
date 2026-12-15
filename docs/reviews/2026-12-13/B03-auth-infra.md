# B03 — backend services (auth, mail, LaTeX, blobs, infra) + app/*.py + middleware

Reviewer slice B03. Read-only review. Two items the coordinator flagged as already known are not re-reported.

## Coverage

Every file below was read in full, top to bottom.

**backend/app/services/** (slice files, 6,898 lines)
account_mail.py 398 · agent_scopes.py 231 · agent_tokens.py 242 · app_modules.py 123 · artemis.py 289 · audit.py 59 · auth_policy.py 134 · blob_audit.py 95 · blob_migration.py 83 · blob_store.py 241 · blob_validation.py 40 · bootstrap.py 76 · bounces.py 250 · capabilities.py 191 · compile_jobs.py 83 · crypto.py 59 · email.py 144 · ephemeral_store.py 258 · exercise_library.py 102 · exercise_resource_store.py 53 · jwt.py 98 · key_envelope.py 192 · latex.py 139 · latex_assets.py 90 · latex_package_rules.json 116 · latex_packages.py 399 · latex_resources.py 166 · latex_score.py 24 · layout_reports.py 66 · login_throttle.py 108 · logo.py 144 · maintenance.py 325 · mfa.py 219 · mfa_secret.py 42 · overview_flags.py 11 · password_reset.py 108 · pending_token.py 20 · pseudonyms.py 96 · registration.py 163 · result_deliveries.py 146 · scan_storage.py 69 · step_up.py 105 · texlive_tree.py 72 · texrunner.py 432 · tokens.py 23 · totp.py 90 · webauthn.py 284 · `__init__.py` 0

**backend/app/** cli.py 441 · cli_common.py 52 · cli_maintenance.py 179 · config.py 328 · database.py 49 · dependencies.py 325 · latex_worker.py 53 · main.py 360 · `__init__.py` 0

**backend/app/middleware/** body_limit.py 91 · cors.py 43 · csp.py 35 · maintenance_header.py 30 · origin_guard.py 24 · rate_limit.py 29

**backend/latex-texlive/** texmf.cnf 9 · install.sh 19 · profile.txt 13 · packages.txt 29 (read for context)

Outside the slice, read only to check callers and callees: routers/auth/session.py (throttle, cookie flags, refresh, change-password), routers/keys.py (envelope PUT), routers/submissions.py (savepoint vs scan store), routers/grading_reviews.py (savepoint), services/result_shares.py (blob writes), routers/admin/users.py (reset-factors), deploy/docker-compose.deploy.yml (latex worker), backend/Dockerfile, docs/breach_response_checklist.md, docs/dev/agent_bridge.md, schemas/auth.py, schemas/mfa.py, schemas/key_envelope.py.

**Totals:** 69 files, about 9,000 lines.

## Findings

1. **high** — Security/privacy finding, tracked in a private security advisory (A02).

2. **medium** — Security/privacy finding, tracked in a private security advisory (A05).

3. **medium** — Security/privacy finding, tracked in a private security advisory (A07).

### 4. MEDIUM (latent) · data loss · PLAUSIBLE (SQLAlchemy semantics, no current path found) — `services/blob_store.py:236-241`

**Defect.** `_after_rollback` listens to `Session.after_rollback`. SQLAlchemy 2.0 also fires that event when a SAVEPOINT (`begin_nested`) rolls back (`SessionTransaction.rollback`: `transaction._parent is None or transaction.nested`). The handler then pops *all* `_WRITTEN` refs of the session and deletes those files, even though the outer transaction will still commit rows that name them. It also drops every pending delete, which leaks old files until the sweep.

**How it fails.** Today, `submissions.upload_submission` runs its savepoint (`_ensure_student_identity`) *before* `store_scan`, and `grading_reviews` and `bounces` write no blobs. So no live path is known. The first route that writes a scan or share blob and then uses `flush_or_conflict` or any savepoint loses the file it just committed. That is the "scan missing" incident class `storage_partitions.md` warns about.

**Fix.** Keep the written and pending lists per transaction: snapshot them at `after_transaction_create` for nested transactions, or check `session.in_nested_transaction()`. Delete only refs written inside the rolled-back savepoint. Add a regression test: blob write, then savepoint IntegrityError, then commit, then the file still exists.

5. **medium** — Security/privacy finding, tracked in a private security advisory (A16).

6. **medium** — Security/privacy finding, tracked in a private security advisory (A17).

### 7. MEDIUM · operational/auth · CONFIRMED — `services/mfa_secret.py:107-132`, `services/mfa.py:172-177,150-154`, `services/jwt.py:57,98`

**Defect.** `SECRET_KEY` alone keys the JWTs, the TOTP secret encryption and the backup-code digests, with no key ring or `kid`. Rotating it, which is step 2 of `docs/breach_response_checklist.md` ("Immediately update SECRET_KEY"), silently has three effects:
- `_load_secret` returns None, so every TOTP code is `"invalid"` and counts as a second-factor failure (lockouts);
- every backup code stops matching;
- `start_enrollment` refuses re-enrolment because the dead credential is still `confirmed_at`, and `enrolled_factors` still counts it.

**How it fails.** After a rotation, every password+TOTP account (no passkey) can present only one factor. It cannot sign in and cannot self-heal; an admin must reset factors account by account.

**Fix.**
- Support `SECRET_KEY_PREVIOUS` (or separate `MFA_SECRET_KEY`, `JWT_SECRET_KEY`) and re-encrypt on use.
- Make an undecryptable credential count as not enrolled, so re-enrolment is offered.
- Make the checklist say what rotation breaks.

8. **medium-low** — Security/privacy finding, tracked in a private security advisory (A08).

### 9. LOW · data loss (operator path) · CONFIRMED — `services/blob_audit.py:152-159` + `services/blob_store.py:157-162`

**Defect.** `exists_sync` swallows `BlobStoreUnavailable` (which `_resolve`→`root()` raises per call when the sentinel becomes unreadable) and returns False. `audit` validates the store once at the start; if an rclone mount drops mid-run, every later row reads as "missing".

**How it fails.** `check-blobs --forget-missing --yes` then clears `scan_path` on rows whose files are intact. That contradicts the docstring "an unmounted store must never read as every file missing".

**Fix.** In `audit`, call `_resolve(ref).is_file()` directly and let `BlobStoreUnavailable` abort, or re-check `root()` before `forget_missing`.

10. **low** — Security/privacy finding, tracked in a private security advisory (A06).

### 11. LOW · robustness · CONFIRMED — `services/totp.py:60-69`

**Defect.** `candidate.isdigit()` accepts non-ASCII digits (for example "١٢٣٤٥٦" or superscripts). `hmac.compare_digest(str, str)` then raises `TypeError` ("comparing strings with non-ASCII characters is not supported"), and the code schemas (`schemas/auth.py:52,109`, `schemas/mfa.py:10`) have no pattern.

**How it fails.** The login TOTP factor, step-up and enrolment confirmation answer 500 instead of "invalid". The 500 also rolls back, so no failure is counted.

**Fix.** Use `candidate.isascii() and candidate.isdigit()`, or `pattern=r"^[0-9 ]{6,10}$"`.

12. **low** — Security/privacy finding, tracked in a private security advisory (A05).

13. **low** — Security/privacy finding, tracked in a private security advisory (A08).

### 14. LOW · performance/availability · CONFIRMED — `services/pseudonyms.py:293-303`

**Defect.** The rekey issues two UPDATEs per pair (up to 100,000 pairs, so 200,000 round trips; see `BODY_LIMIT_REKEY`) while holding the exam row lock taken by the compare-and-set.

**How it fails.** Every `require_pseudonym_version` (FOR SHARE) on that exam blocks for the duration, and the request outlives Cloudflare's 100 s.

**Fix.** One `UPDATE … FROM (VALUES …)` per table, or `executemany` with `bindparam`.

15. **low** — Security/privacy finding, tracked in a private security advisory (A05).

16. **low** — Security/privacy finding, tracked in a private security advisory (A05).

17. **low** — Security/privacy finding, tracked in a private security advisory (A07).

### 18. LOW · reuse · CONFIRMED — `services/latex_resources.py:176-179`, `services/logo.py:36-39`

**Defect.** Two more copies of the `latex-assets` directory resolution. The keeper is `texrunner.ASSETS_DIR`, which `latex_assets.py` already imports. The "without a cycle" justification is stale: `texrunner` imports nothing from `app`.

**Fix.** Import `texrunner.ASSETS_DIR` in both places.

### 19. LOW · reuse · CONFIRMED — `services/registration.py:141-163` vs `services/layout_reports.py:130-144`

**Defect.** Same quiet-period throttle and the same "approved admin e-mails" query. A third copy of the admin-address query exists via contributions.

**Fix.** Extract `admin_addresses(db)` (and the quiet-period check) into one helper and move both callers.

### 20. NIT · performance

- `latex_resources._bundled_asset_names()` walks `latex-assets` with `rglob` on every `validate_resource_name` call (once per resource per compile, and per merge). Cache it (`@cache`).
- `blob_store.root()` re-reads and parses the sentinel JSON on every `_resolve`: every scan read, and every file in a sweep or audit, over an rclone mount.
- `mfa.remaining_backup_codes` loads rows to count them.

### 21. NIT · misleading comments

- `auth_policy.py:159` speaks of a setting and a config validator for `REQUIRED_FACTOR_COUNT`; neither exists.
- `auth_policy.py:185-197` keeps a dead `try/except ImportError` ("Passkeys arrive with the WebAuthn work").
- `pending_token.py:1` says losing the store "degrades to the ten-minute expiry"; `consume` actually fails closed (an unknown jti means spent).
- One further comment mismatch is tracked in a private security advisory (A17).
- `logo.py:33` has a garbled `# :` comment.

### 22. NIT · project rules

- `latex_packages.py:1-8` has a multi-line module docstring; the rule is one line.
- `capabilities.require_result_delivery` (`:407`) is a plain `def` (threadpool), unlike its async siblings and their comment.

### 23. NIT · WebAuthn hardening

- `webauthn.py:241-243` duplicates py_webauthn's own sign-count check, which already rejects `new <= stored` when either is above 0.
- Two further hardening notes are tracked in private security advisories (A04, A05).

### 24. NIT · config and input handling

- `config.py:199-211` silently drops scheme-less `FRONTEND_ORIGINS` entries and does not require https outside development.
- `exercise_library.filtered` does not escape `%`/`_` in `search` (a wildcard ILIKE over `latex_body`).

## Clean

What I checked and found sound:

- **Agent scopes.** Default-deny is bound by route identity (`bind_routes`, startup failure on unknown or duplicate mounts). Forbidden prefixes are asserted at import. Agent tokens are refused on admin routes (state check) and on pending, enroll and cookie-only dependencies (they never read the header). Sending both a cookie and a token is refused. `permanent=true` is blocked. Effective scopes are re-evaluated per request, including the storage-mode gate. The token secret is SHA-256 hashed and compared in constant time, including for an unknown id. The token format refuses the key part.
- **Sign-in policy.** `satisfies` and `may_remove_factor` match backend/CLAUDE.md. A pending account is refused in `_decode_session`. Non-full scopes are refused in `get_current_teacher`. `X-Expected-Account` gives 409.
- **Login throttle.** Keyed per account on a hashed, normalised email. Capped exponent, never escalated while locked (`assert_not_locked` precedes every password and factor check). Second-factor counter kept apart. Commit before raise in `_refuse`.
- **TOTP.** Replay is guarded by a conditional UPDATE on `last_used_step`. ±1 step window, constant-time full-window evaluation, and a replay is not counted as a failure. Backup codes use a keyed digest and are spent by a conditional UPDATE.
- **WebAuthn.** Challenge single-use via `take`, RP ID bound into the handle and the challenge key, origin list equals `FRONTEND_ORIGINS`, user verification required on both ceremonies, legacy RP IDs refused for registration, a foreign passkey refused in step-up.
- **Registration and reset tokens.** 32-byte urlsafe tokens, SHA-256 stored, registration claimed by a conditional DELETE, a pending account refused on reset, newest link only, no existence oracle in `request_registration`.
- **Artemis.** Exact host allowlist, https only, `follow_redirects=False`, 401/403/redirect mapped to 400 `ERR_ARTEMIS_AUTH`, other failures to 424, deadline below the client timeout, no token or body logged.
- **Mail.** `EmailMessage` (default policy) rejects CR/LF in headers. HTML parts are escaped. TLS is verified for SMTP and IMAP. The bounce poll lock and its commit-then-expunge ordering are correct.
- **Blob store.** Refs are server-generated (`kind/group/name-token.bin`). `_resolve` refuses escapes and the root itself. Writes are atomic (tmp, fsync, replace, size check). The sentinel binds the store to its stack. The migration is per-row conditional and verified.
- **Assets and TeX Live tree.** Only manifest-listed names resolve; symlinks out of the tree are skipped.
- **Resource handling.** Flat sanitised names, reserved names, SVG refused, inline only for png/jpeg/pdf with nosniff, RFC 5987 filenames.
- **texrunner.** `safe_path`, a child environment allowlist, a timeout kill that also covers CancelledError, a compile slot semaphore with its own wait limit, format build lock and failed-format memory, bounded SyncTeX inflation, server paths stripped from logs and SyncTeX. The worker is read-only, keeps `/tmp` on tmpfs, drops all capabilities, sets `no-new-privileges` and sits on an internal network.
- **Compile jobs.** Per-teacher and global caps, an unguessable job id, foreign jobs answer 404, results kept for a limited time.
- **Middleware.**
  - CORS: exact-origin allowlist with no pattern outside development, and credentials only for listed origins.
  - Origin guard: shares one predicate with CORS and the 500 handler; the 500 handler adds CORS headers only for allowed origins.
  - Body limit: streams and checks Content-Length.
  - Ordering: CORS outermost, so 413 and 403 carry CORS headers.
  - Other: GZip skips sealed blobs; docs and OpenAPI are disabled outside development.
- **Cookies** (`routers/auth/session.py:71`): `HttpOnly; Secure; SameSite=Strict`, refresh cookie path-scoped. HSTS with `includeSubDomains` comes from the frontend `_headers`.
- **Config.** Placeholder or short `SECRET_KEY` and weak `INITIAL_ADMIN_PASSWORD` are refused outside development. Rate limiting defaults to Redis outside development. Blocklisted link domains are refused when SMTP is set.
- **Maintenance.** Phase logic, freeze, revision compare and auto-end safety nets; sign-in closes at "final"; admins exempt.
- **Database.** Function-scoped `get_db` commits before the response.
- **CLI.** The DB password is never echoed, password length is enforced, the last admin is protected, `set-role` revokes refresh tokens, and maintenance commands are stable.
- **Pseudonym rekey.** Coverage, collision and compare-and-set checks are correct (only its speed is flagged, finding 14).
- **Capabilities and app modules.** Decisions sit only in `capabilities.py` and `app_modules.py`.
