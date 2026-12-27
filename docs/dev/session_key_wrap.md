# Session keys across reloads: sealed under a per-tab key (S10 part 2)

Status: **signed off 2026-10-31, implemented** (issue #179). The first half of S10 (zero-filling key bytes on lock) shipped with #173.

## Problem

To survive an F5 reload, the unlocked tab kept its key material in `sessionStorage` as base64: the data key (`bg_session_master_key_raw`), the AES-GCM session key and the fallback/legacy pairs. Anything that reads `sessionStorage` got the keys in one call: a browser extension or tool that dumps storage, the session-restore files a browser writes to disk, a copied profile.

## Design

- **Wrapping key.** Each tab has a random AES-GCM-256 key, generated with `extractable: false`, kept in its own IndexedDB database `examance-session-wrap` (store `keys`, keyed by a random tab id). It is outside Dexie on purpose: no version bump blocks open tabs, and `vaultTables()`, `clearAllTables` and `replaceWorkspace` never touch it. Code: `frontend/src/lib/crypto/sessionWrap.ts`.
- **What sessionStorage holds.** `bg_session_tab` (the tab id) and `bg_session_sealed` (the six secret entries as one JSON, sealed with a fresh IV and AAD `session-wrap:v1:<tabId>`). Nonce, e-mail, account id, role, mode and key id stay plain; they are not secret. No raw key entry is ever written; the sealed copy is stored before raw entries are removed, so a crash in between costs a sign-in, never a raw key at rest.
- **Reload.** `restoreFromSessionStorage()` reads the tab id, loads the wrapping key, opens the record and imports the keys as before. A missing key or a record that does not open behaves like an empty `sessionStorage`: the layout asks other tabs (BroadcastChannel) and then sends the user to `/unlock`.
- **Lock and sign-out.** `lock()` clears `sessionStorage` synchronously and drops **every** tab's wrapping key (every tab locks with it). Other tabs, on the lock broadcast, drop their own. `reset()` (account mismatch) drops only this tab's key. All IndexedDB writes run through one promise chain, so a drop never lands after the key of a quick re-unlock.
- **Duplicated tab.** Duplicating a tab copies `sessionStorage`, tab id included. Each tab holds the Web Lock `examance-tab:<tabId>` for its lifetime; a tab that cannot claim the id it found is a copy. It still opens the shared record, then mints its own id and key and re-wraps. It never deletes the original's key.
- **Sweep.** At restore, keys whose tab lock no live tab holds and that were not used within the idle timeout (60 minutes, `hygiene.ts`) are deleted: they belong to closed tabs. Without Web Locks there is no sweep and no duplicate detection; the keys go at the next lock.
- **Deploy.** A tab of an older build still holds raw entries. The first restore adopts them, writes the sealed record and removes the raw entries, so nobody is signed out by the update.
- **No IndexedDB or WebCrypto** (some private modes, a blocked origin): nothing secret is persisted (fail closed). F5 then asks other tabs and signs in again.

## Threat model and honest limits

- **Stops:** passive reads of `sessionStorage` (storage dumps, extensions that read storage without running code on the page, session-restore files), and copying a tab's storage into another browser.
- **Does not stop:** script running on the origin. It cannot export the wrapping key, but it can use it to open the record, and it can ask for the keys on the BroadcastChannel (`REQUEST_KEYS`, unchanged, in memory only). Anyone who reaches an unlocked tab reads the data, as before.
- **Disk:** Chromium serializes non-extractable keys into its IndexedDB files unencrypted. Someone holding a copy of the browser profile with both the session-restore data and the IndexedDB files can still recover the keys; the split only raises the bar.
- When the wrapping key is lost (swept, dropped by a lock, profile cleared), the user signs in again. No data is lost; the vault opens from its key envelopes as always.

## Tests

`frontend/tests/sessionStore.test.ts` (jsdom + `fake-indexeddb`):
- no raw key entry after unlock;
- restore in a fresh module instance;
- a missing wrapping key, after which restore fails and the sealed record is cleared;
- lock drops the key;
- a duplicated tab gets its own id and leaves the original key;
- raw entries of an older build are re-wrapped.

## Server-side auth and data-key rules

Details behind the never-rules in `backend/CLAUDE.md` (background: `docs/data_flow_and_security.md`; any change here touches auth/crypto, read that and `docs/breach_response_checklist.md` first).

**Sign-in factors.** A passkey stands alone (`SELF_SUFFICIENT_FACTORS`) only because every ceremony requires user verification; enrollment still demands two factors. `app/services/auth_policy.py` is the only place the rule lives. TOTP is second-position only, and not key-capable (server-side secret, six digits): TOTP plus a PRF-less passkey could sign in yet not read its own exams, hence `may_remove_factor` never goes below two factors or below the last key-capable one.

**Login and scopes.**
- `POST /auth/login` returns `{status, satisfied, available}` and sets a short-lived, single-use, non-refreshable `auth_pending` cookie. Backend tests that log in go through `tests/factors.py` (`sign_in`, `complete_login`, `complete_reset`).
- Every response that starts a full session (`status: ok` from a factor endpoint or `/auth/refresh`, and `/auth/change-password`) carries `access_expires_at` (UTC, the access token's `exp`; issue #414), so the client refreshes shortly before it instead of on every load. Never put a token in the body.
- Client side (`lib/api/accessExpiry.ts`): the API client records the expiry from every sign-in answer and refresh in memory and `sessionStorage` (`bg_access_expires_at`, not a secret); `clearSessionStorage` (lock, sign-out, reset) forgets it. A reload calls `refreshSession()` only when it is unknown or less than two minutes away (`refreshDue`); the 401 → refresh → retry path in `client.ts` stays the safety net. Refresh and access token are minted together, so a skipped refresh means a refresh token minutes old: its seven-day sliding window loses nothing. What the skip gives up: a session ended elsewhere is noticed at the first request that needs it instead of at the reload.
- Access-token scopes: `full` (two distinct factors), `auth_pending`, `enroll` (fewer than two factors enrolled), `reset_pending`. `get_current_teacher` demands `full`; `get_pending_teacher` returns a `PendingSession` for the rest.
- Reads (`GET /keys/envelopes`, `/mfa/status`, the passkey list) accept the non-full scopes; a `reset_pending` session reads the envelopes only after the second factor (`auth_policy.may_finish_reset`), and then always the whole set, because the pinned fingerprint covers every row. Adding a factor (TOTP enroll/confirm, passkey registration) and writing envelopes accept only `full` and `enroll` (an account still enrolling has one factor, and its wizard stores the key first). A reset stores its set inside `/auth/reset-password`, whose token must belong to the session's account.
- Adding a factor (`/mfa/totp/confirm`, `/webauthn/register/options`) and replacing the backup codes take a `confirmation` with a second factor the account already has (`step_up.confirm_factor_change`), else 403 `ERR_CONFIRMATION_REQUIRED`; only an account still being set up needs none (`must_confirm`). A new endpoint that adds a factor calls it too, under `lock_current` and before any write. A passkey is confirmed with the options, before the browser creates it; the challenge is stored for the account and that use, so only a confirmed one registers. When the browser refuses or the prompt is closed, `passkeyRegistration.ts` keeps the confirmed options for the next click of the same session (4 of the challenge's 5 minutes). The new authenticator's code is checked first and cannot confirm itself.
- `available` is returned only after a factor is proven; an endpoint answering "which factors does this email have" would be an account-existence oracle.

**Ending access.** `auth_session.end_all_access` ends every session and agent token of an account: password write, factor removal, admin factor reset, `set-role`, refresh-token reuse.
- It, `/auth/refresh` and every accepted factor first lock the account row (`account_lock.lock_account`), so a refresh running at the same moment either finishes before and is deleted, or finds its row gone. Endpoints that call it take the lock before their other writes, so the order is always account first.
- It deletes the refresh rows. `revoked = true` stays for rotation and sign-out only: presenting a revoked token counts as reuse and ends all access, so a device signed out by a password change would otherwise end the new sessions with its next refresh.
- It sets `teachers.sessions_valid_from`, the one mark all tokens are checked against. Access, refresh and pending tokens carry the value they were issued under (claim `mark`, 0 = never ended) and are valid only while it is the account's current one (`jwt.session_ended`), so every other device is refused at its next request and the clock plays no part. The endpoint that ended the access re-issues the caller's cookies afterwards (`restart_as_only_session`). Tokens without the claim are compared by issue time in whole seconds. `password_changed_at` is for display.
- An endpoint that changes factors, password or key copies takes the lock with `account_lock.lock_current`: it answers 401 `ERR_STEP_EXPIRED` when the account's access was ended after the request loaded the account, so a request already under way adds nothing to it.
- **Factor reset by an admin** (`services/factor_reset.py`, shared by `POST /admin/users/{id}/reset-factors` and `cli.py reset-factors`): removes authenticator, backup codes and passkeys. `device_lost` keeps the password; `suspected_misuse` also moves `password_hash` to `blocked_password_hash` (kept until a new password is set, only to refuse the same one, `ERR_PASSWORD_BLOCKED`), invalidates the password's key copy and mails a set-password link after the commit. An invitation has neither hash (`password_reset.password_blocked`).
- A new password deletes the account's unused reset links (`drop_unused_reset_links`).

**Approval.** `teachers.approved_at` NULL = pending self-registration. `advance_sign_in` answers `approval_pending` (no cookie) only after a factor was proven; `get_current_teacher`, `get_pending_teacher`, `/auth/refresh` and `verify_reset_token` refuse such accounts. `approved_at` has no default on purpose (fail closed): every new `Teacher(...)` write path, tests included, must set it. Registrations live in `registration_requests` until the mailed link is used, so `teachers` only holds verified addresses. Public registration endpoints answer identically for known and unknown addresses and send mail from `BackgroundTasks`.

**Capabilities.** Per-account features (`allow_server_results`, `allow_server_latex`, `allow_exercise_sharing`, `allow_result_delivery`) are decided in `app/services/capabilities.py` only; `require_server_latex` / `require_server_results_writable` / `require_exercise_sharing` / `require_result_delivery` gate the endpoints. Result writes stay allowed while an account revoked in `all-server` mode still has to move its results out; reads and deletes are never gated. The Artemis relay rules are in `docs/dev/result_sharing.md`.

**Admins.** An endpoint that reads or writes exams, exercises, results or their settings depends on `get_teaching_teacher` (router-level `dependencies=[...]` for a wholly teaching router), never on bare `get_current_teacher`; no `/admin/*` endpoint returns another account's teaching data. Sole exception: layout reports (`routers/layout_reports.py`, issue #134), content the teacher explicitly sent to the admins.

**Account deletion.** `app/services/account_deletion.py`; kept exercises are ownerless (`teacher_id` NULL, `exam_id` NULL, group NULL): never treat `teacher_id IS NULL` as "visible to everyone". The SQLite test database does not enforce foreign keys, so tests cannot observe cascades.

**The data key is random and wrapped, not derived.** `key_envelopes` holds one wrap per factor; the payload is a bundle (`{dek, fallback, legacy}`) because `decrypt()` walks the whole PBKDF2 chain. Client side: `lib/crypto/keyEnvelope.ts` (wrap/unwrap) and `lib/services/keyEnvelopeService.ts` (lifecycle). Rules that cost data if broken:
- `sessionNonce` stays `getUserSessionNonce(email)`: server-stored ciphertext was sealed under it.
- `openWithPassword(..., { allowCreate })`: only a password the server has just accepted may create the first envelope set. The unlock page tracks `passwordVerified`; the vault prompt after a passkey-only sign-in and the resume pass `allowCreate: false`. No other path creates a first set, so an account needs one full password sign-in before a passkey can open its data.
- Creation needs `fresh_account` (server: no envelope, no row in any table naming the teacher except the sign-in tables in `_NO_CONTENT_TABLES`, `storage_mode` null) and `holdsDataOf` false (this browser's workspace); if anything is unclear, no new key is generated. `storage_mode` covers hybrid results in *another* browser: nothing is stored before the mode is chosen, and nothing sets it back to null; keep both true. Otherwise a set is stored only if its key opens existing records (`services/keyProof.ts`), else `KeyCopiesMissingError` and nothing is written.
- One data key per account: `replace_envelope_set` locks the account and answers 409 `ERR_KEY_ENVELOPE_EXISTS` to a set with another `key_id` unless `replaces_key_id_b64` names the stored one (`startFreshVault`), which also ends the other sessions (`restart_as_only_session`). The loser of two first sign-ins must open the stored set and never use its own key.
- A set that changes the data key or the recovery copy of a stored set needs `confirmation` (authenticator or backup code, or a passkey; never the password; a full session always has one of them), else 403 `ERR_CONFIRMATION_REQUIRED`. The first set of a new account needs none, and neither does the recovery step within five minutes after a sign-in with a second factor while the password's copy is marked `invalidated_at` (`step_up.proven_just_now`). `/auth/change-password` may change neither key nor recovery copy. In the browser those writers take a `ConfirmFactor` (`security/FactorConfirmDialog`: sends first, asks when the server wants it, stays open while saving). Consequence: a recovery copy sealed with an older KDF is not renewed when it opens; only the password copy is.
- `vaultFromSession` returns copies. After every prompt call `assertSessionStillHolds(vault)` before storing a key copy: it throws when the session was locked (`SessionLockedError`) or holds another key (`OtherDataKeyError`). `buildBundle` refuses an empty key.
- Key copies are written only for the data key in use: every writer reads the stored set through `fetchSetOf(vault)` and sends `vault.keyId`, never the stored id (`OtherDataKeyError`: sign in again).
- A PRF passkey that signs in but cannot open the vault is healed: once the vault opens by password/recovery, `finishUnlock` writes a fresh wrap for it (`passkeyToHeal`). `EnvelopeChangedError` is never healed; it is the envelope-substitution alarm. Registration only wraps when the follow-up assertion's `rawId` matches the new credential.
- "Passkey opens data" = a non-invalidated passkey envelope exists (`passkeyWrapIds`), never `supports_prf` (a registration-time guess). Settings' "enable data access" (`enablePasskeyUnlock`) wraps from the open session, ceremony pinned via `allowCredentials`. Passkeys stored in Bitwarden had no PRF as of 2026: they sign in but cannot open data (verify before relying on this).
- Any server-side password write (admin reset, `cli.py set-password`, completing a reset) must call `invalidate_password_wrap`: the server cannot re-wrap a key it has never seen, and marking the wrap stale sends the teacher to the recovery code instead of a vault of blank fields.
- Credential IDs arrive as standard or base64url (the passkey list and `rawId` use base64url): decode only with `schemas/binary.decode_credential_id` and compare decoded bytes.
- `encryption_salt_b64` on student uploads carries the `key_id`, not a salt (historical name).

## Argon2 off the main thread (#414, #424)

The Argon2id hash of `deriveArgon2Key` runs in a module worker (`lib/workers/argon2Worker.ts`, spawned by `spawnArgon2Worker`), with the same parameters (`ARGON2_PARAMS` in `crypto/argon2Core.ts`, the one core shared with the fallback) and output. One worker per derivation, terminated after it, so no secret outlives the call. If it cannot start (no `Worker`, script blocked) or cannot load Argon2 (library or WASM load failure, reported as `{ unavailable }`; `isArgon2LoadFailure` in `argon2Core.ts`) the identical hash runs on the main thread; a hash error reported by a started worker surfaces as `Argon2UnavailableError`, never a retry.

- **Library:** `hash-wasm` (MIT, ES module, WASM inlined in the JS, so it is bundled self-origin and needs only `wasm-unsafe-eval`). It refuses an empty password, so `argon2idHash` throws its own clear error first; no caller wraps under an empty secret. `tests/argon2Core.test.ts` pins argon2-cffi known answers for our parameters, which also matched the previous `argon2-browser`, so every stored envelope still opens.
- **Pre-started worker:** `prewarmArgon2()` (called on `/unlock` and `/reset-password` mount, released on leaving) starts one worker that compiles the WASM and waits holding no secret; the next hash takes it, later ones spawn fresh.
- **Parallel wraps:** `buildSet` derives the password and recovery KEKs at once in two workers (reset, migration, fresh vault), so the wait is one Argon2 run.

Benchmark (headless Chromium, 4 cores, Argon2id t=3 m=64 MiB p=4, median of 5, about ±15 % noise):

| Library | Main thread | Worker | Size |
|---|---|---|---|
| argon2-browser bundled (before) | 336 ms | 412 ms | 46 KB |
| argon2-browser SIMD | 356 ms | 274 ms | 52 KB, 3 files, manual loader |
| hash-wasm 4.13.0 (chosen) | 329 ms | 302 ms | 29 KB |

The library alone gains little; the pre-started worker (no WASM load at submit) and the parallel wraps are the real savings.

## Fast reopen (#424)

Phones kill the app, which drops the tab's `sessionStorage` keys; before #424 every reopen was a full sign-in. Now:

- **Resume.** `/unlock` first calls `refreshSession()` silently (capped at 8 s; the cross-tab refresh lock is waited for at most 10 s, since a frozen phone tab can hold it for good). A `status: ok` answer (a live full-scope session) shows `components/unlock/ResumeStep.svelte`: password, recovery code (both through `VaultUnlockStep`) or a passkey pinned to the account's wrapped credentials (`vaultPasskeyIds()`, `authenticate` without `login/verify`; the cookie is already full scope). It never runs the migration; an account without envelopes goes back to the full sign-in. "Not you?" calls `/auth/logout` and shows the form. Why this is safe: a live cookie plus the password already opens the data through the API, so resume adds no exposure.
- **Lock vs sign-out.** `lockSession({ signOut: false })` is used only by the idle lock; every other caller (navbar button, refused refresh, `WorkspaceBlocked`, `DomainMoveNotice`, integrity alert) revokes the session. Anything but an explicit `false` signs out.
- **Session cap.** 7 days from the last full sign-in (`auth_time`), see `docs/data_flow_and_security.md` "Session lifetime and fast reopen".
- **Device flag** `bg_passkey_unlock` (`lib/auth/passkeyDevice.ts`, localStorage, no account data): set when a PRF passkey opened the vault, cleared when a passkey signed in but could not open it. With it set, `/unlock` fetches the login options alongside the session check and opens the passkey prompt at once (on the resume screen too); iOS refuses a prompt without a gesture, which is treated as a cancel.
- **Autofill.** The e-mail field is `autocomplete="username webauthn"`; `lib/auth/passkeyAutofill.ts` runs a conditional-mediation request while the form shows, refetching options before the 300 s challenge TTL. One `AbortController` owns it: every modal prompt stops it first. Its answer goes through `verifyPasskeyAssertion` and the same `handlePasskey` path.
- **Nudge.** `components/layout/PasskeyNudge.svelte` suggests a passkey after a password or recovery-code sign-in (`bg_opened_by` in sessionStorage), only for teachers on a device with a built-in authenticator (`hasPlatformAuthenticator()`), with no wrapped passkey yet; "Not now" sets `bg_passkey_nudge_dismissed`.
- **Fewer round trips.** `prefetchCapabilities()` asks `/user/capabilities` right after the sign-in step (or resume) succeeds; `fetchCapabilities()` takes that answer once, and the account check runs when it is used.
- **Timings.** `timed()` (`lib/auth/unlockTrace.ts`) prints `[unlock] <step> <ms>` for options, ceremony, verify, envelopes, kdf, workspace and goto; read them on a phone through remote debugging.
