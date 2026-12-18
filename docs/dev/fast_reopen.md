# Open Examance fast on phones: one-tap passkey, session resume, faster Argon2

## Context
Participation grading happens on phones, so the app has to open fast. The bottleneck is not session length: the access token (15 min) refreshes silently and the refresh cookie lasts 7 days. The slow part is the data key, which lives only in the tab's `sessionStorage` (#179). When a phone kills the app, every reopen becomes a full sign-in: e-mail, password, second factor, then Argon2id (64 MiB, t=3, p=4) in single-threaded WASM. On top of that, `/unlock` throws away the refresh cookie that was still valid.

Goal: open with one biometric tap, or with only the password while a session is alive, with no security loss. Sessions actually get a stricter absolute cap than today.

**Stacked on PR #423** (branch `claude/beautiful-rubin-bk3kf1`). That PR already runs Argon2 in a throwaway per-call worker (`crypto/argon2Core.ts`, `workers/argon2Worker.ts`) and adds `access_expires_at` plus refresh-on-demand (`api/accessExpiry.ts`).
- Work on the assigned branch `ccr-d7699df5-8tv4bl`, created from `origin/claude/beautiful-rubin-bk3kf1`.
- **One draft PR** with base `claude/beautiful-rubin-bk3kf1`; retarget to `main` once #423 merges.
- Title (user-facing): "Open Examance in one tap on phones: passkey sign-in starts by itself, a live session resumes with just your password or fingerprint, and sign-in computes faster".

## Owner decisions (grilling done)
- Resume may use **password or passkey (PRF)**, with the recovery code as fallback. Rationale: a live full-scope cookie plus the password already opens the data via script today, so resume adds no exposure.
- **Absolute session cap: 7 days** from the last full two-factor sign-in. Today sessions slide forever. Existing sessions are grandfathered: the cap counts from their next refresh, so nobody is signed out by the deploy.
- **Idle lock keeps the server session** so it can be resumed. The navbar button stays a full sign-out that revokes the session.
- A **dismissible passkey nudge banner** after a password sign-in, on any device with a built-in authenticator (phones, Windows Hello, Touch ID); not phone-only.
- Cold start: **auto-prompt** for the passkey when the device flag is set, **plus WebAuthn autofill** (conditional mediation).
- One PR.

## Part A: backend, session lifetime and revocation (touches auth: read `docs/data_flow_and_security.md` and `docs/breach_response_checklist.md` first)
1. **`auth_time` claim** in the refresh JWT (`services/jwt.py` `create_refresh_token`):
   - `issue_session` (`services/auth_session.py`) takes `auth_time`. A fresh sign-in (`advance_sign_in`) passes now; `/auth/refresh` and `/auth/change-password` copy it forward, as `amr` is copied today.
   - A token without `auth_time` (legacy) gets now at its next rotation (the grandfathering).
2. **Cap:** new setting `SESSION_MAX_DAYS: int = 7` in `config.py`.
   - `/auth/refresh` revokes the row and answers 401 when `now - auth_time > cap`.
   - The refresh cookie's max-age becomes `min(REFRESH_TOKEN_TTL_DAYS, remaining cap)`.
3. **Revoke on factor removal:** TOTP removal (`routers/mfa.py`) and passkey removal (`routers/webauthn.py`) revoke every other refresh row and re-issue the caller's session. Reuse the change-password pattern (`session.py` ~212), extracted into one helper `revoke_other_sessions(db, response, teacher, session)` that change-password uses too.
4. **A new sign-in revokes the old row:** `/auth/login` and a first-factor `/webauthn/login/verify` revoke the jti of any refresh cookie present, using the same code as `/auth/logout` (extract `_revoke_cookie_session`). Today `/unlock` only deletes the cookie, so the row stays valid.
5. Tests:
   - `backend/tests/test_refresh_cookie_scope.py` / `test_auth.py`: the cap refuses; `auth_time` is carried over rotation; a legacy token is grandfathered once; the cookie max-age shrinks.
   - `test_webauthn.py` / mfa: removing a factor revokes other sessions but keeps the caller's.
   - `test_auth.py`: login revokes the previous refresh row.
   - Sign-ins go through `tests/factors.py`.
6. Regenerate `docs/openapi.json` if the schemas move (they should not: `AuthResponse` already carries id, email and role).

## Part B: frontend resume
1. `api/client.ts` `refreshToken()`: return the parsed `AuthResponse`; `refreshSession()` passes it through. #423 already parses it for `noteAccessExpiryFrom`.
2. **Idle lock:** `db/hygiene.ts` `lockSession({ signOut })`.
   - `tick()` calls it with `signOut: false`: it drops keys, caches and the all-server wipe exactly as today, but skips `/auth/logout`.
   - Manual lock, the refused refresh, `WorkspaceBlocked`, `DomainMoveNotice` and the integrity alert keep `signOut: true`.
   - Update `tests/hygiene.test.ts`.
3. **`/unlock` on mount** (`routes/unlock/+page.svelte` renders; the sign-in state and steps live in `SignInFlow`, `lib/auth/signInFlow.svelte.ts`; the new flow goes in its own component):
   - If not unlocked, call `refreshSession()` silently.
   - On `status: 'ok'`, show **`ResumeStep.svelte`** (`components/unlock/`, opened in place of the form). It shows "Welcome back" with the account's e-mail, a passkey button that starts automatically, the password field, a recovery-code link, and "Not you? Sign in again", which runs `/auth/logout` and shows the normal form.
   - On 401, show the normal form.
   - Reuse, don't copy:
     - `VaultUnlockStep` for the password and recovery fields: extend it with an optional passkey slot or prop instead of duplicating it.
     - `openWithPassword(id, email, pw, { allowMigration: false })`, `openWithRecoveryCode`, `openWithPasskey`.
     - Then the existing `finishUnlock`/`enterApp`, using a synthetic `AuthStep { id, email, role, status: 'ok' }` from the refresh answer.
   - The resume passkey is pinned to the account's wraps (`passkeyWrapIds()`). It calls `authenticate` without `login/verify`, like `enablePasskeyUnlock`; the cookie is already full scope. Extend `webauthn/client.ts` `authenticate` to accept a list of credential IDs (today it takes one).
   - The resume step never runs the migration. With no envelopes it falls back to the full sign-in.
4. Docs: `docs/dev/session_key_wrap.md` gets a "Fast reopen" section covering resume, the cap, lock vs sign-out, the device flag, autofill, and why resume adds no exposure. Also touch `docs/data_flow_and_security.md` on session lifetime, and the help text (`i18n/*/help.ts` "locks itself after inactivity").

## Part C: one-tap passkey on cold start, and the nudge
1. **Device flag** `bg_passkey_unlock` (localStorage, `safeLocalStorage`, no e-mail; `bg_user_email` stays banned):
   - Set after a vault opened by a PRF passkey (sign-in or resume).
   - Cleared when a passkey signs in but cannot open the vault (`EnvelopeFactorMissingError` / `PrfUnavailableError`).
2. **Auto prompt:** with the flag set and no resume, `/unlock` prefetches `login/options` and calls `handlePasskey({ auto: true })` on mount. On iOS a gesture-less prompt is refused, which `isCeremonyCancelled` already treats as silent, so the user falls back to autofill or the button.
3. **Autofill:**
   - `UnlockForm.svelte`: e-mail field gets `autocomplete="username webauthn"`, password field `autocomplete="current-password"`.
   - If `PublicKeyCredential.isConditionalMediationAvailable()`, run a conditional `authenticate(options, { mediation: 'conditional', signal })` (extend `authenticate`).
   - One `AbortController` owns the pending `get()`: the modal auto prompt and the passkey button abort the conditional request first. Options are refetched after the 300 s challenge TTL or an abort.
   - The result goes through `verifyLogin` → `handleAuthStep`, the same path as `handlePasskey`.
4. **Nudge** `components/layout/PasskeyNudge.svelte`, modeled on `DomainMoveNotice`, mounted in the root layout.
   - Shown only when all of these hold: the device has a built-in authenticator (`PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`, which covers phones, Windows Hello and Touch ID; not `isPhone`), a teacher (not an admin), this session opened by password or recovery code (a non-secret sessionStorage marker set in `finishUnlock`), `passkeyWrapIds()` empty, and `bg_passkey_nudge_dismissed` unset.
   - It is not shown on machines without one (e.g. Linux desktops), where a passkey would mean a USB key or a phone QR code, which is slower than password + resume.
   - "Add passkey" calls `services/passkeyRegistration.ts` `addPasskey`; "Not now" dismisses it on this device.
   - i18n in EN and DE.
5. **Fewer sequential round trips** after sign-in: start `loadCapabilities()` right after `login/verify` (or the resume refresh) succeeds, in parallel with `fetchEnvelopes`; `decide()` reuses the in-flight promise. Check against #423's `stores/capabilities.ts` and `db/workspace.ts` changes first.
6. **Timing marks:** a small `[unlock] <step> <ms>` `console.info` trace (options, ceremony, verify, envelopes, KDF, workspace, goto), following the existing ad-hoc `performance.now()` pattern. This lets the owner read the numbers on a real phone through remote debugging. Add it to the reuse map if it becomes a helper.

## Part D: faster Argon2, same parameters and output (on top of #423's worker)
1. **Benchmark first:** headless Chromium in the container with a Playwright page, comparing the current `argon2-browser` bundled build, `argon2-browser`'s SIMD wasm, and `hash-wasm` at t=3, m=65536, p=4.
   - Take the fastest; prefer `hash-wasm` if it is equal (maintained, ES module, runs in Node).
   - Record the numbers in `session_key_wrap.md`.
   - Any WASM must be bundled self-origin (`docs/dev/build_and_csp.md`); `wasm-unsafe-eval` is already allowed.
2. If the library changes, swap it only inside `crypto/argon2Core.ts` (one core).
   - Delete the planted-global guard if the UMD path goes away.
   - Delete the `argon2BundlePlugin` worker plugin, the `optimizeDeps`/`ssr` excludes, the vitest aliases, `src/types/argon2-browser.d.ts` and the bridge external entry.
   - Update the `sri-manifest.json` entry, `THIRD_PARTY_LICENSES.md`, and the `_headers` comment.
3. **Known-answer test:** `tests/argon2Core.test.ts` gets real vectors for our parameters, computed with argon2-cffi `hash_secret_raw` (backend env) and pinned as constants. This works if the chosen library runs in Node. It also proves that existing envelopes still open.
4. **Pre-warmed worker:** `prewarmArgon2()` (pattern from `lib/latex/preload.ts`) spawns one worker on `/unlock` mount (and the reset page) that loads the WASM and waits.
   - `hashInWorker` takes that warm worker if present. It stays one job per worker, terminated after use, so no secret outlives the call.
   - The worker is terminated on leaving the page.
5. **Parallel independent derivations:** `buildSet` (password wrap + recovery wrap, `services/keyEnvelopeService.ts` ~156/174) derives both KEKs concurrently in two workers. This affects reset, migration and fresh vaults.

## Handoff (2026-12-09, implementation done; next: owner tests by hand)

**Done:**
- Part A (backend): `auth_time` claim, 7-day cap (`SESSION_MAX_DAYS`), `restart_as_only_session` on factor removal and change-password, `revoke_presented_refresh` at logout and sign-in. Tests in `backend/tests/test_session_cap.py`.
- Part B (resume):
  - `refreshSession()` returns the refresh answer (`RefreshAnswer`).
  - The idle lock calls `lockSession({ signOut: false })`; every other caller signs out (anything but an explicit `false` does).
  - `/unlock` checks the session on mount and shows `components/unlock/ResumeStep.svelte` on `status: ok`. It reuses `VaultUnlockStep`, extended with an optional passkey button, `autoPasskey`, `title`/`intro` and a hidden username field.
- Part C (passkey on cold start):
  - `lib/auth/passkeyDevice.ts`: `bg_passkey_unlock`, `bg_opened_by` (sessionStorage), `bg_passkey_nudge_dismissed`.
  - Auto prompt with options fetched alongside the session check.
  - `lib/auth/passkeyAutofill.ts` (conditional mediation, one AbortController, refetch at 290 s).
  - `components/layout/PasskeyNudge.svelte` in the root layout.
  - `prefetchCapabilities()` after the sign-in step or resume.
  - `timed()` traces (`lib/auth/unlockTrace.ts`).
- Part D (Argon2):
  - `hash-wasm` in `crypto/argon2Core.ts` with an empty-password guard. The UMD plugin, the excludes and `src/types/argon2-browser.d.ts` are gone. The vitest alias now maps `hash-wasm` to the mock.
  - Known-answer tests in `tests/argon2Core.test.ts` (verified once against the real library in node).
  - `prewarmArgon2()` on `/unlock` and `/reset-password`.
  - Parallel KEKs in `buildSet`.
- Docs: `session_key_wrap.md` ("Argon2 off the main thread", "Fast reopen"), `data_flow_and_security.md` ("Session lifetime and fast reopen"), user docs EN/DE (settings), in-app help, reuse map, third-party licenses, `_headers` comment, SRI manifest.

**Decisions taken during implementation:**
- The resume passkey starts by itself only when the device flag is set. Without it, a passkey with a wrap may live on another device, and a prompt there would show a QR code.
- Resume shows a spinner while the session check runs (one round trip). A 401 or an offline check shows the normal form.
- The three recovery-after-reset handlers became `components/unlock/RecoveryStep.svelte`. They now all finish through `finishUnlock`, which also shows a new recovery code, so the page stays about the same size (~680 lines; it was 666 before).
- `isCeremonyCancelled` moved to `webauthn/client.ts`, and `authenticate` takes `credentialIdsB64` (a list).
- `buildSet` runs two Argon2 workers at once: about 128 MiB peak on phones during a reset or migration.
- Unit tests were written but not run (repo rule); only svelte-check, eslint, and the KAT check in node.

**Manual test finding 1 (fixed):** `/unlock` once stayed on its spinner until the app was reopened. Cause: `refreshSession()` waited without limit for the cross-tab refresh lock, which a frozen or suspended app instance can hold for good. Fix: the lock wait ends after `REFRESH_LOCK_WAIT_MS` (10 s) as a network error, and the resume check and the resume step's envelope read are each capped at 8 s (`utils/withinTime.ts`), then the normal form or the password field shows. Regression test: `tests/refreshLock.test.ts`.

**Open, for the owner's manual test:**
- iOS Safari: auto prompt without a gesture (expected to be refused silently), and autofill on the e-mail field.
- `[unlock]` timings on a real phone.
- The nudge on Windows Hello / Touch ID, and that it stays hidden on Linux.
- Known gap (Part A): `/webauthn/login/verify` does not see the refresh cookie (path `/api/v1/auth`). "Not you?" on the resume screen signs out first, so the full form appears only without a live session.

**Part D benchmark** (headless Chromium, 4 cores, median of 5, ±15 % noise; argon2-cffi vectors agree with every library):

| Library | Main thread | Worker | Size |
|---|---|---|---|
| argon2-browser bundled (current) | 336 ms | 412 ms | 46 KB |
| argon2-browser SIMD | 356 ms | 274 ms | 52 KB, 3 files, manual loader |
| hash-wasm 4.13.0 (MIT, no SIMD) | 329 ms | 302 ms | 29 KB, ES module, runs in Node |

- Decision: switch to **hash-wasm**. It needs a guard for an empty password, because hash-wasm throws "Password must be specified".
- The library swap alone gains little. The real gains come from the pre-warmed worker (no WASM load on submit) and the parallel `buildSet`.
- KAT vectors (UTF-8 password; output hex, t=3 m=65536 p=4 len 32):
  - "correct horse battery staple", salt 0102…0f10: `6ec690471257037ee9c75b275e6161c1c2f4335ab541400534dba6769a444397`
  - "pässwörd-ü", salt 16×0xff: `69d161107a04f8648d4199c71dc8adfb115b2b1d6493b314db31b999dbd731b8`
  - "" (empty), salt 16×0x00: `08a46bfa3d95bbe9d4d38ced6d3788ba1385cd8a9913afde36f5ba6b2ce824d2` (argon2-browser and argon2-cffi only)
