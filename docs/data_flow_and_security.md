# Examance Data Flow, Encryption-at-Rest, & Security Architecture

This document describes the privacy-first data storage architecture, client-side encryption lifecycle, session hygiene, and DevTools zero-exposure security model implemented in **Examance**.

---

## 1. Overview & Security Invariants

Examance uses a zero-knowledge, client-side encryption-at-rest model designed to prevent unauthorized access to sensitive exam data, student PII, scan images, and grading scores—even when inspecting browser storage via Developer Tools.

### Core Invariants
1. **No Unauthenticated DevTools Access**: When a user is locked or logged out, browser DevTools inspection reveals **zero unencrypted text** (no LaTeX preamble/body, exam metadata, answer keys, fallback codes, or raw scores). Storage is either completely purged (`all-server` mode) or stored as opaque AES-256-GCM binary ciphertexts (`hybrid` mode, where student data, submissions and scores live only in the browser).

   *Previously broken here (2026-08-17, now fixed):* `encryptStudent()` used to re-emit `fallbackCode`, `studentName` and `studentNumber` as plain properties next to the ciphertext it had just made of those same fields, `studentRepository.save()` persisted that record unchanged — and did so *before* the storage-mode check, so pupil names landed in local IndexedDB even in `all-server` mode — and `fallbackCode` was a plaintext Dexie index. Identity fields now exist only inside `payloadCt`; `encryptStudent()` refuses to write them at all without a key; the local write happens only outside `all-server` mode; and Dexie v9 drops the index and strips the columns from existing rows. Tracked as L17 in `legal_audit_dsgvo.md` §4.
2. **Key material is tab-scoped.** Every user has a server account; the data key is unwrapped in the browser from the password the user enters (or another factor, §2), and **the password itself is never persisted anywhere**. There are no local passphrase vaults any more: the `all-local` mode was discontinued with issue #47. To survive an F5 reload, the `sessionKey` and master key bytes are kept in **`sessionStorage`**, which is per-tab and cleared when the tab closes, but only **sealed** (issue #179): AES-256-GCM under a random, non-extractable per-tab wrapping key kept in its own IndexedDB database (`examance-session-wrap`, `crypto/sessionWrap.ts`, details in [dev/session_key_wrap.md](dev/session_key_wrap.md)). They are wiped on manual lock, on inactivity timeout and on a lock broadcast from another tab, and a lock also deletes the wrapping keys. `localStorage` holds only the Argon2id salt, the session nonce, and non-secret UI state (e.g. language, the storage-mode boot cache `bg_storage_policy`, the MC-detection thresholds in `bg_omr_settings`) — never a key or a password. **Nothing derived from the password is written to IndexedDB**; the wrapping key is random.

   *This is a deliberate trade of key exposure for usability: re-prompting on every reload was judged worse for the grading workflow. The sealing stops passive reads of `sessionStorage` (storage dumps, session-restore files, a copied tab), not script on the origin: such script cannot export the wrapping key but can use it, and it can ask other tabs for the keys. Chromium also stores non-extractable keys unencrypted in its IndexedDB files, so a copied browser profile still yields them. The vault is only as private as the browser profile is: anyone who can run script on this origin, or who reaches an already-unlocked tab, can read the data.*

   *Earlier builds of the anonymous local mode generated a random password and stored it in `localStorage`, beside the IndexedDB it protected. That defeated encryption at rest entirely. The whole local mode has since been discontinued; see "Legacy local data" in §5.*
3. **Data Loss Prevention**: Edits and grading annotations are protected against tab closing/reloading (`beforeunload`) and SvelteKit client-side SPA navigation (`beforeNavigate` via `sessionStore.isDirty`).

---

## 2. Key Derivation & Encryption Architecture

The data key is **random and wrapped**, not derived from the password. This is the
change that makes a password reset survivable: the key that opens the vault stays
the same across one, and only the wraps around it are rewritten.

```mermaid
flowchart TD
    DEK[Random 32-byte Data Key] --> HKDF[HKDF-SHA-256]
    Nonce[Session Nonce] --> HKDF
    HKDF --> SessionKey[Session CryptoKey - AES-256-GCM]

    SessionKey --> AESGCM[AES-256-GCM Encrypt / Decrypt]
    FreshIV[Fresh 12-byte Random IV] --> AESGCM
    RecordPayload[Record Payload / Text / LaTeX / PII] --> AESGCM
    AESGCM --> CiphertextPayload[Encrypted Uint8Array Blob]

    Password[User Password] --> PwKEK[Argon2id + HKDF -> Password KEK]
    RecoveryCode[Printable Recovery Code] --> RcKEK[Argon2id + HKDF -> Recovery KEK]
    PwKEK --> WrapPw[Wrapped Key Bundle - password]
    RcKEK --> WrapRc[Wrapped Key Bundle - recovery]
    DEK --> WrapPw
    DEK --> WrapRc
    WrapPw --> Server[(key_envelopes table - ciphertext only)]
    WrapRc --> Server
```

### Key envelope

Each factor that may recover the data key derives a **key-encryption key** in the
browser and wraps its own copy. The server stores only ciphertext, a public
per-factor salt and public KDF parameters (`key_envelopes`,
`backend/app/routers/keys.py`), never a recovery code or the data key. The
password does reach the server: signing in or confirming with it and setting a new one
send it over TLS, the server checks or hashes it (Argon2id) and never stores or
logs it. During a password reset the copies are handed out only after the second
factor.

* **Wrapped payload** is a *bundle*, not a single key: `{dek, fallback, legacy}`.
  `decrypt()` walks primary → PBKDF2-600k → PBKDF2-1k, so a real vault can hold
  records that only open under a superseded key. All three are captured at
  the account's first envelope set, the one moment they exist together.
* **AAD** binds each wrap to `teacher_id | kind | key_id | envelope_version`, so a
  wrap cannot be replayed as a different factor or against a different key
  generation.
* **Fingerprint pinning.** AAD cannot stop a *server* that substitutes the whole
  envelope set — it would pick both sides. The client therefore pins a SHA-256 of
  the set in `localStorage` after the first successful unwrap and refuses a set it
  has not seen before, on every open path (password, recovery code, passkey). A set
  that fails to unwrap is never pinned. A legitimate change made on another device
  (password change or reset, new recovery code, passkey added or removed) trips the
  same alarm: the sign-in asks whether the teacher made it themselves
  (`EnvelopeChangedDialog`, `openAcceptingChange`). Only an explicit confirmation
  drops the pin (`acceptChangedEnvelopes`); the next successful open pins the new
  set. Cancelling keeps the block (issue #180).
* **Agent wraps sit outside the pinned set** (issue #361, `docs/dev/agent_bridge.md`).
  A token with a student-data permission gets its own `agent` wrap, built in the
  browser under HKDF of a random 32-byte key secret that only the token string shown
  once carries (the server receives `exa_<id>.<secret>`, never the key part).
  `GET /keys/envelopes` never lists agent wraps and the browser never unlocks with
  one, so creating or revoking a token leaves the pin alone. This is safe because the
  pin guards against a *substituted* set the browser would unlock with; a server
  cannot forge an agent wrap without the key secret (AES-GCM fails), and the bridge
  opens only the wrap of its own token. The trust boundary moves with the token:
  whoever holds the full token can decrypt what its scopes reach, which the server
  enforces per route; revoking deletes the wrap at once, and a new data key drops all
  agent wraps.
* **The first password sign-in creates the data key** and its wraps, exactly once
  (`openWithPassword`). Every ciphertext stays valid and nothing is re-encrypted.
* **One data key per account.** `PUT /keys/envelopes` refuses a set for another data
  key (`409 ERR_KEY_ENVELOPE_EXISTS`) unless it names the one it replaces, which
  only "start fresh" does; that also ends the account's other sessions and agent
  tokens. When two devices sign in for the first time at once, both open the stored
  key. The browser writes a key copy only for the data key in use. Replacing the data
  key or the recovery copy needs the second factor again (`403 ERR_CONFIRMATION_REQUIRED`), and so does
  adding a sign-in factor or replacing the backup codes.
* **Missing key copies.** If an account holds data but its key copies are missing on
  the server, nothing is stored unless an existing record opens; the sign-in then
  says to contact the administrator (`docs/backup_and_restore.md`).
* **A server-side password write cannot re-wrap.** An admin reset or
  `cli.py set-password` marks the password wrap `invalidated_at`; the teacher then
  recovers with their recovery code on the next sign-in. An administrator cannot
  restore a teacher's data — by design.

### Cryptographic Algorithms
* **Key-encryption keys**: Argon2id (`time=3, memory=64MB, parallelism=4, hashLen=32`) over a **random 16-byte per-factor salt**, then HKDF-SHA-256 with a per-factor `info` string. The hash runs in a throwaway module Web Worker (`workers/argon2Worker.ts`, terminated after each derivation, password bytes transferred and zeroed there), so the UI does not freeze; parameters and output are unchanged, and only a worker that cannot start or cannot load the Argon2 library falls back to the same hash on the main thread (#414). Where Argon2 is unavailable, nothing is encrypted or wrapped and the app says so. PBKDF2-HMAC-SHA-256 keys (600,000 and the superseded 1,000 iterations) exist only to decrypt.
* **Session Key Derivation**: HKDF-SHA-256 combining the data key and `sessionNonce`. For an authenticated account the nonce is derived from the email address — it is HKDF salt rather than a secret, and every record ever written was sealed under it.
* **Recovery code**: ~198 bits from `crypto.getRandomValues`, rendered in a Crockford-style base32 alphabet with `I`, `L`, `O` and `U` omitted because they are misread off paper. Shown exactly once.
* **Symmetric Encryption**: AES-256-GCM with fresh 12-byte IV generated per operation via `crypto.getRandomValues`.

### Sign-in factors

A sign-in needs **a passkey alone, or two of three** factors: password, passkey,
authenticator (TOTP). The passkey stands alone because every ceremony requires
user verification — possession plus a local biometric or PIN
(`SELF_SUFFICIENT_FACTORS`); password and TOTP never complete a sign-in by
themselves. Signing in with only a passkey changes nothing about the keys: the
PRF wrap yields the same data key, and the session key is derived exactly as
after a password sign-in. A password the server has not just accepted (e.g. the
vault prompt after a non-PRF passkey sign-in) may unwrap an existing envelope
but never creates the first one, which would lock the data key under an
unchecked password. A teacher who enrols all three survives losing any one of them, which is
the point — a hard second factor with no way back is a support incident waiting
to happen. `app/services/auth_policy.py` is the single place the rule lives.

Two rules, not one:

1. At least two factors enrolled. An account below that is held in an
   enrollment-scoped session and reaches nothing else.
2. At least one **key-capable** factor. An authenticator can prove who you are
   but cannot unwrap the data key — its secret is server-side and six digits
   carry no entropy to derive from. Without this rule an account could sign in
   and still not read its own exams.

Nothing is disclosed before a factor is proven. There is deliberately no endpoint
answering "which factors does this email have": that is an account-existence and
account-profile oracle. The list of remaining factors comes back only after the
first one succeeds. TOTP is second-position only, since a code identifies no
account and taking an email alongside it would rebuild the same oracle.

The token that carries a sign-in forward authenticates nothing but the next step:
ten-minute expiry, no refresh cookie, single use, and the second factor is checked
against the account named in the token rather than an email the caller supplies.

TOTP is RFC 6238 on the standard library, verified against the RFC's own test
vectors. Codes are accepted once — the highest accepted step is stored — so a code
seen over a shoulder inside its 30-second window cannot open a second sign-in.
Secrets are encrypted at rest under a key derived from `SECRET_KEY`; the server
must compute the expected code, so this is not zero-knowledge, but a database dump
alone yields no working seeds. **Rotating `SECRET_KEY` therefore invalidates every
enrollment.**

### Passkeys

A passkey is the third factor. The ceremonies use `py_webauthn` rather than a
hand-rolled parser — attestation objects are CBOR/COSE, and hand-rolled parsers
for those are how relying parties get CVEs.

Registration requires at least an enrollment-scoped session; authentication
requires none, which is the point of a first-position factor. The ceremony takes
no account identifier: the credential is discoverable, so the authenticator names
the account, and asking the server which passkeys an email has would rebuild the
oracle the rest of the design avoids. A passkey contributes exactly one factor
whether it is presented first or second.

Where the authenticator implements the **PRF extension**, the passkey is also
key-capable: the browser derives a secret inside the authenticator that never
leaves the device, and that secret wraps a copy of the data key. `prf_salt` — 32
public bytes fixed at registration — is the PRF *input*, not its output, which is
why storing it server-side gives nothing away. Where PRF is unavailable the
passkey signs in and nothing more; `supports_prf` records that and the settings
panel says so, because a teacher who assumes otherwise ends up with an account
they can reach and exams they cannot read.

Adding a passkey in a signed-in session wraps the data key with the PRF secret the
registration ceremony itself returns, where the provider evaluates PRF at creation
(Google Password Manager, iCloud Keychain); only otherwise does a second, pinned
assertion follow (issue #71). The wrap is round-trip-checked before it is stored, and
a wrap that later fails to open is re-sealed by the sign-in heal path.

`sign_count` is stored and checked by py_webauthn: once either side is non-zero, a
counter that does not go up (the spec's clone signal) is rejected. A constant `0`
means the authenticator does not count at all, which most platform ones do not, so
that is accepted. `tests/test_webauthn.py` pins this for the locked library version.

**Relying-party ID is per stack.** `WEBAUTHN_RP_ID` defaults to the `FRONTEND_URL`
host. Production and preview are different registrable domains, so a passkey
registered against one will not work against the other and each stack needs its
own enrollments. That is WebAuthn, not something configuration can paper over.

### Password reset

A reset re-establishes the password, so the password is unavailable by definition
and the emailed token stands in for it — as **one** of the two factors. Mailbox
access alone completing a reset is precisely the bypass this closes.

It also restores access to the teacher's *data*, not only their login. The data
key is unwrapped in the browser with the recovery code and re-wrapped under the
new password; nothing is re-encrypted. The new password and the matching key copy
are written in one transaction, because two round trips could leave an account
whose password changed and whose key copy did not — indistinguishable from a
working account until the next sign-in opens nothing.

A teacher without their recovery code can still reset: the account comes back, the
old ciphertext stays sealed, and the UI says so in those words before proceeding.
An account that never finished enrolling is the one case where the emailed token
carries the reset alone — it has no second factor to offer, and requiring one
would strand it.

### Login throttling

`POST /auth/login` is bounded twice. slowapi's existing limit is keyed on the
client IP, which stops a spray from one host but not a guesser rotating
addresses; `app/services/login_throttle.py` adds a failure counter keyed on the
*account*, stored in Redis under a SHA-256 of the email (so the store is not an
account listing) and mirrored onto `teachers.locked_until`.

The cooloff is exponential and **capped** (`LOGIN_LOCKOUT_MAX_SECONDS`, one hour
by default). That cap is a deliberate trade, not an oversight: any per-account
lockout hands someone who knows an address a denial-of-service against its owner,
so the lock always expires on its own and is never escalated by further attempts
once set.

An account that has no password set answers exactly like a wrong password. The
older, distinct response told an unauthenticated caller which addresses have
accounts here.

A refused authenticator or backup code counts in a separate per-account counter
(`login:factorfail:`), so knowing the password does not reset the guesses at the
second factor: only a sign-in that ends in a session clears it
(`register_success(..., session_issued=True)` in `advance_sign_in`). TOTP and backup
codes are spent with conditional `UPDATE`s, so two parallel requests cannot use one
code twice, and Argon2 hashing runs off the event loop.

### Session lifetime and fast reopen (#424)

The access cookie lives 15 minutes and is refreshed silently; the refresh cookie rotates on every use. Since #424 a session has an **absolute cap of 7 days** (`SESSION_MAX_DAYS`) counted from the last full sign-in (`auth_time` on the refresh token, carried over every rotation); past it `/auth/refresh` revokes the row and answers 401, and the cookie's max-age never outlasts the cap. A new sign-in revokes the refresh row the browser presented, and a password change, removing a factor (authenticator app or passkey), an admin's factor reset, a role change and starting with a new data key end every other session of the account at once: each token carries the account's `sessions_valid_from` it was issued under and is valid only while that is unchanged.

The **idle lock** (60 minutes, `db/hygiene.ts`) drops the tab's keys but keeps the server session, so `/unlock` can **resume** it: one factor (password, PRF passkey or recovery code) unwraps the data key from the envelope the live session can already fetch. This adds no exposure: a live full-scope cookie plus the password opens the data through the API today. The navbar's lock button stays a full sign-out that revokes the session. Details: `docs/dev/session_key_wrap.md` "Fast reopen".

### API on the frontend's site (issue #198)

The browser reaches the API at the build's `PUBLIC_API_URL` (`frontend/src/lib/api/origin.ts`), which every production build needs; it must share the frontend's registrable domain. There is no user-configurable server address any more. Because the API is same-site, the session cookies are `SameSite=Strict`, so no other site can make the browser send them. CORS admits only `FRONTEND_ORIGINS` (default: the origin of `FRONTEND_URL`, no pattern), the origin guard refuses state-changing requests from any other `Origin`, and the page's CSP `connect-src` names exactly this origin (during a domain move also the old API). The client address comes from the reverse proxy as before (`PROXY_ALLOWED_IPS`).

A domain move keeps passkeys of the old domain usable on the new one through WebAuthn related origins: the old domain serves `/.well-known/webauthn` listing the new origin, the backend accepts the old RP ID only for ceremonies that ask for it (`WEBAUTHN_LEGACY_RP_IDS`), and the client then insists on a new passkey. Procedure: [Move to another domain](domain_move.md).

### Maintenance mode (issue #130)

New sign-ins pause at the second maintenance reminder: the factor endpoints refuse a non-admin (`503 ERR_MAINTENANCE_LOGIN_BLOCKED`) before the pending token is spent, and `advance_sign_in` before a full session is minted; every check comes after a proven factor, so it reveals nothing about an address. Refresh tokens keep working, so open sessions survive. While a window is down, `get_teaching_teacher` answers `503 ERR_MAINTENANCE`, which freezes teaching writes for the maintenance backup (the client's offline queue replays them afterwards), and password, key-envelope, MFA, passkey and account changes answer `503 ERR_MAINTENANCE_ACCOUNT_PAUSED` (`require_not_frozen`, admins exempt), so a restore of that backup cannot silently revert them. **Presence**: the public status poll marks a signed-in teacher as online in the ephemeral store under a SHA-256 of the account id (90 s), plus "warned"/"ready" for the current window (2 h); admins see only counts. No IP, no timestamps per person beyond that window, nothing in the database. Maintenance backups (`maintenance-backups/`, restic tag `maintenance`) are plaintext dumps like `restore-safety/` and are deleted after `BACKUP_KEEP_MAINTENANCE_DAYS` (3 days by default). Details: `docs/dev/maintenance_mode.md`.

### Account registration and approval

Accounts come from an admin invitation, the CLI or bootstrap, or self-registration (issue #53, always available). The operator guide is `account_creation_and_management.md` §7; this is the security shape.

**Roles (issue #58).** An admin account manages users and the server only. It holds no exams, exercises or results: every teaching endpoint refuses it (`get_teaching_teacher`, `403 ERR_TEACHER_ROLE_REQUIRED`), its capabilities offer no storage mode or feature, and the browser never opens a workspace for it. No admin endpoint returns another account's teaching data or statistics. Self-registration only ever creates teachers; `cli.py set-role` changes a role and signs the account out everywhere.

**Flow.** `POST /auth/register {email}` mails a single-use link, `POST /auth/register/complete {token, new_password, note?}` creates the account with the password the registrant chose. An address whose domain is on the admin's allowlist (`allowed_email_domains`, exact match on the part after `@`) is approved on the spot with that domain's features; any other account is **pending** (`teachers.approved_at` is NULL) until an admin approves it. The registration touches no key material: there is no key envelope until the first sign-in, when the browser creates the data key and the recovery code as for any new account.

**Where it lives.**

| Table / column | Holds | Personal data? |
| :--- | :--- | :--- |
| `account_deletion_requests` | Account id, SHA-256 of the 32-byte random token, the keep-exercises choice, expiry. At most one row per account, until the link is used (the account goes with it), replaced or expired (`ACCOUNT_DELETION_TOKEN_TTL_MINUTES`, default 60). | No (an id) |
| `registration_requests` | E-mail address in plaintext, SHA-256 of the 32-byte random token, expiry, last-sent time. One row per address, until the link is used, replaced or expired (`REGISTRATION_TOKEN_TTL_HOURS`, default 24). | Yes (address) |
| `teachers.approved_at` | NULL = pending. No default, deliberately: a write path that forgets it fails closed. Migration `0028` backfilled existing accounts with `created_at`. | Account metadata |
| `teachers.registration_note` | Optional free text (up to 500 characters) for the approving admin. Erased on approval; never stored for an allowlisted address; never put in a mail. | Yes (free text) |
| `teachers.allow_server_results`, `allow_server_latex`, `allow_exercise_sharing`, `allow_result_delivery` | The per-account feature switches (§5). | Account metadata |
| `allowed_email_domains` | The admin's always-allowed domains and their features. | No |

Until the link is used no `teachers` row exists, so that table holds verified addresses only.

**The approval gate.** A pending account holds no token of any kind: not a session, not an enrollment token, not a reset token. `advance_sign_in`, which every factor endpoint (passkey included) goes through, answers `approval_pending` with no cookie. As defence in depth `get_current_teacher`, `get_pending_teacher` and `POST /auth/refresh` refuse an unapproved account, `POST /auth/forgot-password` sends it nothing, and reset tokens are refused for it.

**No account-existence oracle.** The rule of §2 holds here too. `POST /auth/register` always answers `202` with the same message and sends no mail for an address that already has an account; the mail is sent from a background task after the response, so the response time does not tell either (`/auth/forgot-password` was changed the same way, since awaiting SMTP in the request made an existing address measurably slower). Sign-in answers `approval_pending` only after a factor (the password) was proven; a wrong password for a pending account is the same `401 ERR_INVALID_CREDENTIALS` as for an unknown one, so knowing an address teaches nothing.

**Abuse limits.** Both public endpoints are limited to 20 per hour per IP; a verification mail to the same address is sent at most every `REGISTRATION_RESEND_COOLDOWN_SECONDS` (default 300), and a new link invalidates the old; the admin notice mail carries only a count and a link, never the registrant's address or note, and is skipped when another pending account arrived within the last 15 minutes. An unapproved account can create nothing: it has no token to do so. The allowlist is a trust decision of the admin: listing a public mail provider would approve everyone at it, so the Admin UI warns against it; entries match exactly (no subdomains, no wildcards), and a change never touches existing accounts.

**Account deletion.** Self-deletion is two-step: a signed-in request mails a single-use link (`account_deletion_requests`: account id, SHA-256 of a 32-byte random token, the keep-exercises choice, expiry of `ACCOUNT_DELETION_TOKEN_TTL_MINUTES`, default 60), and the public confirm endpoint deletes the account behind a valid token. The preview endpoint never deletes, so link scanners are harmless; the token travels in request bodies, never in an API URL. Possession of the mailbox plus a request made while signed in is the authorisation; an attacker with a stolen session alone cannot delete the account. A kept exercise loses its owner and group and is visible to no one.

**Retention.** The retention job deletes expired `account_deletion_requests` rows and expired `registration_requests` rows and pending accounts older than `PENDING_ACCOUNT_RETENTION_DAYS` (default 90). Only a plain `teacher` account with no exam, exercise or key envelope qualifies. The audit row is `USER_REJECTED` with the actor `system:retention-cron` and a hash of the account id, never the address. Admin rejection deletes the account at once.

**Limit: a pending registrant has no session**, so they cannot use the in-app export or deletion (`/user/me/export`, `/user/me/deletion-request`). Their data is the address, a password hash and an optional note; a request under Art. 15 or 17 goes to the operator, and rejecting the registration (or the 90-day purge) erases it. See R14 in `dpia_art35.md`.

**Audit.** `USER_REGISTERED`, `USER_APPROVED` (actor `system:allowed-domain` for an automatic approval), `USER_REJECTED`, `USER_FEATURES_CHANGED`, `ALLOWED_DOMAIN_ADDED`, `ALLOWED_DOMAIN_CHANGED`, `ALLOWED_DOMAIN_REMOVED`. Migration `0028` also adds `PASSWORD_CHANGED` to the audit enum: `/auth/change-password` had been writing it without it ever being a member, which PostgreSQL rejects.

**Addresses in the audit log.** For a request made for an account (signed in, registering, requesting a password reset, or a failed sign-in, `LOGIN_FAILED`), the audit log writes the client's IP address as a keyed hash (HMAC-SHA-256, key derived from `SECRET_KEY`, `services/crypto.hash_ip`), so equal addresses can be matched; after a rotation of `SECRET_KEY` new hashes no longer match earlier ones. No endpoint returns the hash. The retention job deletes every entry, hash included, after `AUDIT_LOG_RETENTION_DAYS` (default 365). The backend's own log holds operating and error messages without IP addresses; requests are not logged one by one.

**GDPR erasures in the audit log.** Next to the `DELETE` entry, an erasure notes the hash of exam and pseudonym (or of the roster id), dated when the teacher asked for it. The server compares it with changes that waited on another device (`docs/dev/trash.md`).

---

## 3. Data Storage Topology & Encryption-at-Rest

| Entity Table | Plaintext Index Fields | Encrypted Payload (`payloadCt` & `payloadIv`) | DevTools Exposure when Locked/Logged Out |
| :--- | :--- | :--- | :--- |
| `exams` | `id, teacherId, retentionUntil` | Title, LaTeX preamble, LaTeX template, info text, testart, klasse, datum, nr, fach, topic, teacher name, the versions (labels, retake dates, page breaks; issues #339, #348) | Opaque Binary Ciphertext / Purged |
| `exercises` | `id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent` | Title, exercise name, LaTeX body, answer choices, correct answers | Opaque Binary Ciphertext / Purged |
| `examExercises` | `[examId+versionId+exerciseId], examId, versionId, exerciseId, orderIndex, mcGroupId` | N/A (UUID links only) | Standard IDB table |
| `examMcGroups` | `id, examId, versionId, orderIndex` | N/A — title, scoring text and order are layout metadata for MC-group LaTeX rendering only, not exercise content; see [MC and exam data model](dev/mc_model.md) | Standard IDB table |
| `examStudents` (Dexie v12; `students` before) | `[examId+pseudonymHmac], examId`, `pseudonymVersion` | Student PII — `fallbackCode`, `studentName`, `studentNumber`, the time extension and large-print switch (`timeExtension`, `largePrint`, issue #265: they reveal a disadvantage compensation, so they exist only inside the sealed payload), the planned exam version (`versionId`), and the raw pseudonym (`pseudonymRaw`, e.g. a name from a sticker QR) with its SHA-256 (`pseudonymBase`) (`payloadCt`) | Opaque Binary Ciphertext / Purged |
| `submissions` | `id, examId, pseudonymHmac`, `pseudonymVersion`, `versionId` (the exam version the page codes named, not personal) | Total score (`totalScore`), scan image blob (`scanCt`), annotations vector layer (`annotationCt`) | Opaque Binary Ciphertext / Purged |
| `exerciseScores` | `id, submissionId, exerciseId` | Score value (`score`), selected options, OMR metadata (`omrMeta`: detection result, per-bubble raw fill ratios and immutable detector state, page alignment stats, and the `run` snapshot — detection time, settings and algorithm version used) | Opaque Binary Ciphertext / Purged |
| `gradingReviews` (issue #226) | `id, examId, submissionId` | The objection and reply thread of one submission (per item: text, points before and after, timestamps); follows the storage mode like scores, server table `grading_reviews` | Opaque Binary Ciphertext / Purged |
| `omrTemplates` | `id, examId` | Detected bubble/fiducial page rects (`OmrTemplatePayload.pages`), used for MC auto-grading | Opaque Binary Ciphertext / Purged |
| `exerciseResources` | `id, exerciseId, [exerciseId+filename]` | Raw file bytes (`dataCt`) of a teacher-uploaded LaTeX resource (image, PDF, data file). `filename`, `mimeType` and `byteSize` stay plaintext — they are index/display fields, not content | Opaque Binary Ciphertext / Purged |
| `auditLog` | `id, action, timestamp` | Action note details | Opaque Binary Ciphertext / Purged |
| `trash` (Dexie v13, hybrid only; server counterpart `trash_items`, below) | `id, groupId, purgeAfter` (plus kind, exam id, deleted-at) | The deleted `examStudents`, `submissions` and `exerciseScores` rows exactly as they were stored, still sealed under their own row-bound additional data; nothing is decrypted or re-encrypted. Entries taken over from the server's trash are sealed for this browser with the same key and bindings | Opaque Binary Ciphertext / Purged |
| `sealedQueue` (Dexie v22) | `id, timestamp, workspaceId` (plus method, path, headers, flags, and the id or pseudonym of the row a POST creates) | The body of a write waiting for the connection, read and sent in one order with `offlineQueue`, AAD `queue:v1:<id>`; not cleared by a lock, since it exists nowhere else ([Offline queue](dev/offline_queue.md)) | Opaque Binary Ciphertext / Kept until sent or discarded |

**Pseudonyms are keyed per exam (S3, issue #177).** `pseudonymHmac` is `HMAC(K_exam, SHA-256(raw))`, with `K_exam = HKDF-SHA-256(data key, "examance-pseudonym-v1", examId)` derived in the browser and never sent. The server and the plain IndexedDB columns therefore hold no value that can be tested against a guessed name or school id, and the same pupil gets unrelated values in different exams. Rows of older builds (version 1: the raw value in IndexedDB, its unkeyed SHA-256 on the server) are re-keyed after unlock by `services/pseudonymRekey.ts`; on the server that is a rename the client sends as old/new pairs, so the server learns which old value became which new one, nothing more. Details and limits: [dev/pseudonym_hmac_and_aad.md](dev/pseudonym_hmac_and_aad.md).

**Every ciphertext is bound to its record (S11, issue #178).** AES-GCM additional data `"<kind>:v1:<id>"` ties exams, exercises, keyed students (`examId:pseudonymHmac`), submissions, scans and annotation layers (the submission id), scores, audit entries, OMR templates and resource files (`resource.id`) to the row they belong to: a ciphertext copied onto another row by whoever writes the store (the server in `all-server` mode, any script with IndexedDB access in `hybrid`) fails to open and is marked `decryptFailed`, never re-sealed. Records sealed earlier still open without the binding and gain it on their next write; nothing is re-sealed in bulk, so older scans stay unbound until rewritten. For exams, exercises and resources the binding protects only the browser cache, since the server holds those in plaintext.

*Previously broken here (2026-10-03, now fixed):* in the then-existing `all-local` mode, creating an exercise variant in the library (`handleSaveVariant()`, `routes/exercises/+page.svelte`) wrote the new variant, and the base exercise it had just tagged with a group id, to `exercises` without `encryptExercise()`. Name, LaTeX body and answer choices sat in IndexedDB in plaintext. Both writes are now sealed. Rows already affected are re-sealed the next time the library loads under a key (`sealPlaintextRows()` in `exerciseRepository.ts`). This was teacher-authored exercise content on the teacher's own device, not student data, and nothing left the device.

*Where server-side scans are stored (issue #114).* Scan ciphertexts are stored either in Postgres or as files under `BLOB_STORAGE_DIR`, which can be a local directory or an rclone mount on a cloud store. Either way the bytes are the same AES-256-GCM ciphertext from the browser, so the storage provider learns only sizes and timestamps. Erasure follows the rows: replaced files go after the commit, and the daily retention run sweeps any file no row references. A file whose row a teacher deleted stays until the deleted row's trash entry is restored or erased (at most `RETENTION_GRACE_DAYS`, 7 days; see "Trash" below); the sweep treats every trash entry's file as referenced. Erasure requests (`?permanent=true`) skip the trash and remove the file at once. Backups (opt-in, restic, encrypted before upload) keep an erased record for at most about `BACKUP_KEEP_MONTHLY_MONTHS` months. A database restore (`restore-backup.sh db`) leaves an unencrypted dump of the previous state in `restore-safety/` on the server for `undo`; it must be deleted once the restore is confirmed. A database restore also brings back data erased after the snapshot time, so erasure requests made since then must be carried out again (`docs/backup_and_restore.md`). Details: `docs/dev/storage_partitions.md`.

*Examtimer export (issue #265).* The Timer dialog hands an exam's class, subject, title, working time and the distinct time extensions to the room timer Examtimer, a separate static web page (address: the teacher's setting `bg_examtimer_url` in `localStorage`, default `https://examtimer.valentin-herrmann.com/`). It is the teacher's explicit action, as a downloaded JSON file or as a link opened in a new tab whose data sits in the URL fragment, which browsers never send to a server; Examance itself makes no request to that page. No student name is included unless the teacher ticks "Show first names", and then only the first name of a student who is the only one with that extension. Details: [dev/time_extensions.md](dev/time_extensions.md).

*Trash on the server (issues #125 and #196).* A teacher's delete (an exam, a student, a submission, scores, cleared grading or annotations, a library exercise or resource file, a logo, a closed exercise or exam proposal, links and MC groups dropped from an exam) first copies exactly the rows it removes into `trash_items`, then deletes them. Encrypted columns stay ciphertext inside the compressed payload, so the trash holds nothing the live tables did not; plaintext fields (exam titles, exercise names and LaTeX) stay plaintext, like in the live tables. The entry's label may carry the sealed student identity so the browser can show the name; the server cannot read it. Entries are kept `RETENTION_GRACE_DAYS` (7) days, then erased by the retention job together with their scan files; the teacher can restore or erase them earlier on the Trash page, and account deletion erases them at once. `?permanent=true` on the student, submission and scores deletes (the GDPR Art. 17 erasure, `frontend/src/lib/gdpr/erasure.ts`) bypasses the trash. In `hybrid` mode the browser keeps the matching local trash (table above). Details: [dev/trash.md](dev/trash.md).

*What the table means per location.* It describes the browser representation (IndexedDB). On the server, the student data above (identities, scans, annotations, per-exercise scores) is client-side encrypted. **Plaintext** there: exam metadata (title, class, course, subject, date, teacher's surname, information text), LaTeX, exercises (name, points, answers, resource files), course titles and each submission's `total_score` (see below). In `all-server` mode IndexedDB is only a purged-on-lock cache; in `hybrid` mode `students`, `submissions` and `exerciseScores` exist only in IndexedDB.

### Courses, persistent students, gradebook and participation (issues #374, #375, #389)

A teacher's courses, the students in them across exams and years, and the enrolments between them (`docs/dev/courses.md`). Only the course **title** is plaintext on the server (it is printed on exams like the class). Course details, the persistent students (name, ids, e-mail, sticker payload, time extension, large print) and the enrolments (class number, joining and leaving dates) are sealed client-side under the account data key with row-bound AAD (`courseDetails`, `rosterStudent`, `enrolment`) and follow the results mode: server rows in `all-server`, IndexedDB only in `hybrid`, moved by `resultsMover.ts`. Retention: no automatic expiry; the Courses page reminds the teacher after `teachers.roster_reminder_months` (default 24) without a running course, deletes go through the trash, `?permanent=true` and `gdpr/rosterSubject.ts` are the Art. 17 erasure, and the server purge on a move to hybrid erases the server roster too.

*Server tables and browser tables.* On the server: `courses` (plain title, sealed details incl. the grading scheme and the seating plans), `roster_students`, `course_enrolments`, the gradebook's `grade_items` and `grade_entries` (issue #375) and `participation_notes` (issue #389). The room library (`teachers.room_layouts`, `GET /rooms`) is plaintext on the server in every mode: room names and table layouts only, never a pupil; who sits where and the seat names stay in the sealed course details. In IndexedDB (`hybrid` only): `courseDetails`, `rosterStudents`, `courseEnrolments`, `gradeItems`, `gradeEntries` and `participationNotes`. Every gradebook and participation row is sealed with row-bound AAD (`gradeItem`, `gradeEntry`, `participationNote`, the last bound to course and student); only ids and timestamps are plain, which reveal how many grades and notes exist and when, never what they say. A participation note keeps its earlier versions and a deleted note stays as a sealed tombstone (a legal log); `DELETE /participation/notes/{id}?permanent=true` only erases a fresh note (deleted within 100 minutes and never edited; the server refuses one older than 105 minutes from its `created_at` with `422 ERR_NOTE_NOT_FRESH`) and bypasses the trash. The Art. 17 erasure (`gdpr/rosterSubject.ts`) never goes through it: the permanent student delete (`DELETE /roster/students/{id}?permanent=true`) drops the student's notes with the student on the server, the browser drops its own copy, and the server and browser trash entries lose the student's rows. Course and student deletes take their notes into the trash, and erasing a student also strips them from every seating plan and grade-item team (`docs/dev/participation.md`).

### Per-exercise scores on the server

In `all-server` mode, per-exercise results live in the server's
`exercise_scores` table (migration `0021`). Until that table existed they had no
server home at all: `saveScoreEncrypted()` wrote straight to IndexedDB in every
mode, and `lockSession()` wipes IndexedDB in `all-server` mode — so grading an
exam on the server and leaving it for the 60-minute idle timeout destroyed every
per-question score, MC selection and OMR result. Only the submission's
`total_score` survived, because that one has a column.

Unlike `scan_submissions.total_score`, there is **no plaintext score column**.
Score, `selectedOptions` and `omrMeta` are sealed client-side into one
AES-256-GCM payload (`encryptScore`, `lib/db/dbEncryption.ts`) and the server
stores only that blob plus the two foreign keys. A per-question plaintext record
of how a named pupil answered each item reconstructs the answer sheet, which is
a sharper disclosure than an exam total; statistics that need a number use
`total_score`.

Beside the ciphertext, `exercise_scores` and the gradebook's `grade_entries` carry
`agent_token_at`, and `scan_submissions` carries `annotation_agent_at` for its mark
layer: when an AI agent's token last wrote it (migration `0101`). A write by a
signed-in session clears the first two; the third is cleared when the teacher says
they looked through the sheet. The server sets them itself and learns nothing about
the content, neither points nor who confirmed what. Null: no agent write recorded.
The app shows a row with a time as an unconfirmed AI suggestion until the teacher
confirms it (`docs/dev/agent_bridge.md`, "Who wrote last").

The payload is sealed with the row's identity as GCM associated data
(`score:v1:<submissionId>:<exerciseId>`, issue #85), so a ciphertext copied onto
another submission or question (by a bug, or by whoever controls the server)
fails to open and is flagged `decryptFailed` instead of passing as another pupil's
result. Rows sealed before that change open without associated data and gain the
binding on their next save; until then they remain movable. Archive import and the
storage-mode move decrypt and re-seal under the final ids.

Since issue #32, `omrMeta` also carries the raw per-bubble readings (fill ratio,
redo-zone ratio, the detector's own state) and a snapshot of the detection
settings each row was produced with. That is pupil-derived answer-sheet data
and stays inside the same sealed payload: no plaintext column, no index, no log
line. It is erased with the pupil and by retention like the rest of the row. It
exists so a future calibration can learn from teacher verification; any such
learning must run client-side and keep only aggregate thresholds, never
per-pupil samples, and must not remove the human review step (DPIA Art. 22
assumption, `dpia_art35.md`).

`hybrid` keeps scores local, like submissions and student identities — they are
grading results, and that is the axis hybrid mode splits on. In hybrid mode such
results are visible only in the browser that recorded them; the `.bgproj` archive
(§5) is the backup.

### Training-data donation (opt-in)

Off by default; toggled per browser in Settings ("5. MC-Erkennung verbessern
(freiwillig)", `localStorage` key `bg_omr_donation`, versioned — consent v2), and
only active while the teacher is signed in to a server account. When on, after
a teacher verifies or corrects an MC question in the verification view, the
browser sends, per box, one small 80×48 grayscale crop (the box and the
correction field next to it — no question text), the verified label (ticked /
not ticked), the detector's own reading, its numeric features, the
algorithm/schema version and a random per-box `sample_token` to
`POST /api/v1/training/omr-samples` on the operator's own configured backend.
Switching the option off, or signing out, drops everything not yet sent.

**Authenticated, stored unlinked.** The endpoint requires a full session, so only
accounts of the installation (approved by an admin, or from a domain an admin allow-listed, and so holding no token before that) can write into the production
database. The account is used for a per-account daily quota
(`TRAINING_SAMPLES_PER_TEACHER_PER_DAY`, counter keyed by a SHA-256 of the
account id in the ephemeral store, expiring with the day) and nothing else: no
teacher column, no audit entry, no log line. A global daily cap
(`TRAINING_SAMPLES_PER_DAY_MAX`, counted in the database) is the backstop. Quota
answers are 429 without `Retry-After`. The server therefore *knows* which account
donates while the request runs; what it keeps is unlinked.

**Not sent**: names, pseudonyms, exam/submission/question ids, or timestamps
finer than day granularity. The `sample_token` is random, generated in the
browser and kept only in the sealed score row; it lets a re-donation after a
corrected label replace the earlier row instead of leaving a contradicting one.
Server-side, the `omr_training_samples` table (migrations `0022`, `0023`) has no
foreign keys, no teacher and no IP column; each row's `created_on` is
day-granular. Retention is `TRAINING_SAMPLE_RETENTION_DAYS` (default 730 days),
enforced by the retention job and reported by the public `GET /training/status`
for the privacy notice; a kill switch `TRAINING_DONATION_ENABLED` can disable the
endpoint server-wide. An operator can export the dataset via
`python -m app.cli training-export --out samples.jsonl`.

Purpose: train a shared checkbox classifier so a fresh installation gets good
MC detection immediately, instead of starting from the built-in heuristics
alone. Risks and mitigations: re-identification of a donated crop (mitigated by
the tight crop and the absence of any stored id/account/IP) and dataset
poisoning or storage exhaustion (mitigated by requiring an account, the
per-account and global daily quotas, strict request validation
(`extra="forbid"`), consistency filtering applied at training time, and the
kill switch). In `hybrid` mode this is the only
path by which student-derived data reaches a server for *storage* (apart from
the account's own mode data); see the qualifier on server compilation below and
`scanning.s4.p4` in the in-app help.

**Server compilation is processing, not storage.** With "LaTeX Server" enabled, a
compile sends the exam's full LaTeX source (including solution variants) and its
resource files to `POST /compile/latex/jobs`; it is compiled in a temp directory of the
separate LaTeX worker container (no secrets, database or scan files, `docs/hosting.md` §4.5) that
is deleted afterwards, and neither persisted nor logged. The finished PDF (or error) waits in the
backend's memory until the requesting teacher's poll fetches it once, at most 2 minutes, and is
then dropped; another account's poll gets 404 (`app/services/compile_jobs.py`). Student data is never part
of a compile request. It requires a sign-in and the `server_latex` capability of the account (§5; the server answers `403 ERR_FEATURE_NOT_ALLOWED` without it), and
there is no separate consent step: choosing "server" in the settings is the choice. It is a per-browser
preference (default `local`), independent of the storage mode, and `effectiveLatexCompilation()`
uses it only while the account has `server_latex`. With the browser engine chosen, a compile whose
engine fails (not a LaTeX error) goes to the server without asking when the account has
`server_latex` (`fallBackToServer` in `lib/latex/compiler.ts`); the app then offers, once per tab,
to compile on the server from now on.
On low-memory devices (iPads, 4 GB or less) the preference is set to "server" once, without asking,
when the account has `server_latex` (`moveToServerOnce`, `settings/LocalLatexNotice`), since the
browser engine needs about 0.8 GB; Settings shows a hint there, and the teacher can switch back.
A failed compile answers `422 ERR_COMPILE_FAILED` with the full TeX log (`log`, temp-dir path
replaced by `./`, capped at 256 KB) to the requesting teacher only, so it can be shown in the UI
(issue #166); server logs keep only the short `!` diagnostic, never the log.

### Exercise resource files on the server

In both remaining modes (`all-server` and `hybrid`) an exercise's resource files are stored in the
`exercise_resources` table as **plaintext bytes**, exactly as `exercises.latex_body`
is plaintext there: an exercise kept on the server is server-readable by design,
and the server's XeLaTeX (TeX Live) cannot read ciphertext. The compiler runs in a separate `latex` container without secrets, database or scans, with a read-only file system and an internal Docker network (no internet). Each TeX run starts in its own box (`services/tex_box.py`, Linux Landlock): it can read and write its own job folder, read the TeX installation, system libraries and fonts, and open nothing else, in particular no other job's files. On a kernel without Landlock the container compiles one job at a time, and a job's folder exists only while it runs. `texmf.cnf` disables shell escape, and the child process gets an allowlisted environment (no proxy variables). Resource files of exercises that are
not on the server never leave the browser except inline in
a server *compile* request, which writes them to a temp directory that is deleted
with the process — and except the opt-in, anonymised MC training-data donation
described above, which is off by default and independent of storage mode.

While the exercise editor is open the files live under a throwaway staging id in the same
table and are committed onto the exercise (and uploaded, in server/hybrid mode) only when the
editor is saved; closing without saving deletes them.

Teachers are warned in the upload UI not to attach files containing personal data
of pupils. Resource files follow their exercise's lifecycle (`ON DELETE CASCADE`),
which — like exercises themselves — is outside the exam retention sweep. A resource file a teacher deletes (alone or with its exercise) is kept in the trash for up to 7 days and then erased.

### Exam logos on the server

The logo printed in the exam header (issue #46) is stored as **plaintext bytes** like resource
files, for the same reason (the server's XeLaTeX compiles it): `teacher_logos` holds an account's deviation
from the default (`none`, or its own file), `exam_logos` an exam's deviation from its account.
Without a `teacher_logos` row an account prints the bundled default logo (MTG,
`latex-assets/img/logo_mtg.pdf`), which every exam printed before logos were configurable;
resetting deletes the row (an own file that is dropped stays in the trash for up to 7 days). Only PNG, JPEG and PDF are accepted, detected from the magic bytes, at
most 2 MB; they are served back only to their owner with `nosniff` and a sandbox CSP. A logo is
school branding, not personal data of pupils. It follows its owner's lifecycle (`ON DELETE
CASCADE` from the account or exam) and is part of the account export (`GET /user/me/export`, with
the files base64-encoded: the account's setting and own file, each exam's setting and own file)
and of `.bgproj` archives (see Archives).

### Pinned OMR templates on the server (issue #239)

`omr_template_pins` holds the answer-sheet layout (bubble, fiducial and score-box rectangles) of a printed exam, sealed in the browser with AES-256-GCM under the data key, so already printed sheets can still be scanned after later layout changes: the server stores only the ciphertext, the IV and a layout hash, no personal data, and it is deleted with the exam (`ON DELETE CASCADE`; the trash keeps and restores it with the exam).

`exam_statistics` (issue #238, `docs/dev/statistics_snapshots.md`) holds one record per exam: an anonymised score matrix (points per exercise, chosen multiple-choice options and totals of each graded paper, shuffled, without pseudonym, submission id, timestamp, scan, annotation or OMR data) plus exam and exercise metadata, sealed in the browser with AES-256-GCM under the data key. The server stores only the ciphertext, `computed_at` and the teacher's `keep_after_exam_delete` choice, in every storage mode and regardless of `server_results`. Retention's results purge keeps it, so analytics survive the results. Deleting all of an exam's results deletes it. Erasing an exam for good deletes it unless the teacher chose to keep it, and the teacher can delete it at any time; account deletion removes it. Because a row of a very small class could still be recognisable to someone who knows the class, the record is treated as confidential and stays end-to-end encrypted.

### LaTeX packages on the server

The packages a teacher adds to the exam template (issue #108) are stored as **plaintext JSON**
like the LaTeX source they extend: `teachers.latex_packages` for the whole account,
`exams.latex_packages` for an exam's additions (null follows the account). An entry is a package
or library name plus options, checked against a strict character set; it is no personal data of
pupils. Packages an exercise needs stay in its LaTeX (`\usepackage` lines), so they travel with
the exercise. Both lists are part of the account export (`GET /user/me/export`).

### Exercise sharing (issue #65)

A teacher may share an exercise group (all its current variants, with their resource files) with
**every account of the installation**. It is a per-group, opt-in action behind a confirmation that
the content holds no pupil data and may be passed on. Since exercises are plaintext on the server
anyway (see above), sharing needs no key exchange and touches no key material. What changes is who
reads the content, and that the sharer's **e-mail address** is shown with it. The legal basis is the
teacher's consent; stopping the share withdraws it.

* **Visibility is decided in one place**, `backend/app/services/exercise_sharing.py`
  (`shared_with_clause` / `readable_clause`), evaluated per query: a current library row with code,
  `is_public`, an approved owner whose `exercise_sharing` switch is on, and a viewer whose switch is
  on. Revoking a switch hides the rows at once (fail closed) without deleting anything. Ownerless
  rows kept from a deleted account are never visible. A foreign row never carries `teacher_id` or
  `exam_id` in a response; non-shared ids answer 404 like non-existent ones.
* **Copy-on-use invariant.** An exam links only its owner's exercises
  (`_resolve_linkable_exercise` is own-only, archive import links only owned rows). A shared exercise
  is used by copying it into the own library (`POST /exercises/{id}/copy`): a new private group with
  fresh ids, resource files duplicated. Before this, the read predicate allowed linking another
  account's "public" row, and since `exam_exercises` and `exercise_scores` cascade on the exercise,
  its owner's delete (or account deletion) would have removed it from the other teacher's exam and
  deleted that teacher's server-side scores; an in-place edit would have changed an exam already
  printed and graded. Nothing ever set `is_public`, so no such link existed; migration `0030` still
  resets the flag.
* **Resync.** A copied group keeps `source_group_id`, and each copied row keeps
  `copied_from_exercise_id` and `synced_fingerprint` (SHA-256 over LaTeX, question type, answer key,
  penalty, points and the resource files' names, types and content hashes). None of these has a
  foreign key, so nothing on the source side cascades. `GET /exercises/sync-status` reports
  `update_available`, `up_to_date` or `source_unavailable` (unshared and deleted look the same) plus
  `locally_modified`. A resync **never updates a row in place**: each changed variant becomes a new
  version, the previous row stays as history, so exams linking it and their scores are untouched,
  and local edits survive in the version history. It is compare-and-set: the client sends the source
  fingerprints it reviewed in the preview and gets `409 ERR_SHARE_SOURCE_CHANGED` if the source moved
  on meanwhile.
* **Selective and hand-merged resync.** The user may take over a subset of the changed
  variants (the rest stays pending) and edit the merged LaTeX in the dialog. Each chosen variant
  is still compare-and-set against its reviewed fingerprint; an edited result keeps the source
  fingerprint as its sync point, so the copy then reports `locally_modified`.
* **Sharing controls.** Besides the per-group action there is a question after saving an own,
  unshared exercise (issue #263; consent tick required for Yes, answer kept in
  `exercise_groups.share_asked_at`; a remembered "always share" in `teachers.share_new_exercises` is
  standing consent, given once with the same tick and audited as `EXERCISE_SHARE_DEFAULT_CHANGED`),
  bulk share/unshare of all own groups, and a **pause** (`teachers.sharing_paused`,
  checked per query like the admin switch): it hides everything the teacher shares without
  forgetting the per-group choices.
* **Forks** (issue #251). A copy of a shared exercise group, exam or criterion sheet is a standalone
  fork owned by the copier, who may share it again under their own consent (the same tick). Stopping
  the original's share stops further copies and updates from it; it never reaches into forks
  already made, which are the copier's own data. Shared views group forks under their original by
  following provenance pointers in memory (`services/fork_network.py`); the parent's sharer is named
  only while the parent itself is shared with the viewer, and criterion sheets never name anyone.
* **Contributions back to the original** (`exercise_contributions`, migration `0031`). From a
  linked copy, a teacher proposes changed variants (as new versions) and variants they added (as new
  variants) to the author. The proposal is an **immutable snapshot** (LaTeX, answer key, points,
  resource files) the author reviews as a diff against their current version; they may edit it,
  then accept or reject. Accepting adds a new version (`next_version` on the current row of that
  variant, so a proposal based on an older version still lands on top, with a warning) or a new
  variant at version 1; nothing is updated in place. A double accept is refused by a conditional
  update (409). The contributor's e-mail is shown to the author (consent at submit); the author is
  notified in-app and by a throttled mail that carries only a count and a link. Only the two
  participants can see a proposal (404 for anyone else). The payload is cleared at decision time;
  retention drops decided proposals after `CONTRIBUTION_RETENTION_DAYS` (30) and undecided ones after
  `CONTRIBUTION_PENDING_MAX_DAYS` (180). Abuse limits: one pending proposal per variant (a newer one
  withdraws the older), 20 pending per contributor, 30 submissions per hour. Audit:
  `CONTRIBUTION_SUBMITTED`, `_ACCEPTED`, `_REJECTED`, `_WITHDRAWN`. The export lists the proposals an
  account sent.
* **Exam proposals** (`exam_contributions`, migration `0093`, issue #251). From an exam fork, a
  teacher proposes picked parts to the direct parent's author: the picked content fields (plaintext,
  as the shared exam itself; logo bytes only when the logo is picked), the exam structure, removals
  of the original's exercises by id and name, and changed or added exercises as snapshot rows of
  `exercise_contributions` (`exam_contribution_id`). Nothing reaches
  the author's rows until they accept; accepting writes only their rows: exercises as new versions or
  new own exercises, the original exam rebuilt in place under the resync rules (exercises with scores
  keep their row, versions with submissions stay; both lists also come from the author's browser, so
  hybrid results are respected) or a new exam. No grading result, student or submission is part of a
  proposal. Same participants-only visibility, payload clearing at decision, retention, notice mail
  (count and link only), limits (20 pending per contributor, 60 submissions per hour, a newer
  proposal from the same fork withdraws the older) and export as exercise proposals. Audit:
  `EXAM_CONTRIBUTION_SUBMITTED`, `_ACCEPTED`, `_REJECTED`, `_WITHDRAWN`. The merge previews
  (`.../merge-preview` for update, proposal and review) are dry runs: they write nothing and return
  only what the caller may already read (own exams, the shared parent, the proposal they take part in).
* **Content-equal means in sync.** When a copy's variant has the same content fingerprint as its
  source (a proposal accepted unchanged, or the same edit made by hand), the copy owner's next status
  check advances its sync point (`synced_fingerprint`, `copied_from_exercise_id`) instead of offering
  an update, and links an added variant to the identical source variant. This touches provenance
  only, on the copy owner's own rows in their own request; no account writes another account's rows.
  An edited acceptance differs in content and is offered as a normal update.
* **Navigation.** Proposals carry the viewer's own group (`library_group_id`: the original for the
  author, the copy for the contributor; never the other side's id) and `/contributions/summary`
  reports pending proposals per own group, so the library tags groups and links both ways.
* **Owner privacy.** The sharer never learns who copied or resynced (no counts, no notifications).
* **Revocation.** Stopping the share (never gated, also after the switch was revoked) hides the
  group and stops new copies and resyncs; existing copies belong to their copiers. Deleting the
  account removes the originals; copies stay. The keep-exercises path of account deletion unshares.
* **Concurrency.** Writers lock the group row (`SELECT … FOR UPDATE`): a resync, or accepting two
  proposals for one variant, never leaves two current rows. Every decision on a proposal (accept,
  reject, withdraw) claims it with one conditional `UPDATE`; the loser gets 409 and changes nothing.
  Accepting a proposal as a variant refuses a key the group already has (409).
* **No cross-account writes.** Resource hashes (`content_sha256`) were backfilled by migration 0032;
  a row still missing one is hashed in memory only, never written, so a read by one account never
  locks or writes another account's rows.
* **Audit and export.** `EXERCISE_SHARED` and `EXERCISE_UNSHARED` (consent given or withdrawn, single
  or bulk), `EXERCISE_SHARING_PAUSED`, `EXERCISE_SHARING_RESUMED`, `EXERCISE_COPIED`,
  `EXERCISE_RESYNCED` (target: group or account id, hashed). Rows before migration 0032 carry the
  combined `EXERCISE_SHARING_CHANGED`. `GET /user/me/export` lists the account's shared exercises. Copy and resync are
  rate-limited (60 per hour) and run in one transaction each; sharing, copying and resync are
  online-only in the client (never in the offline queue).

### Exam sharing (issue #251)

A teacher may share a whole exam with every account of the installation, read-only, under the same
`exercise_sharing` switch, pause and consent tick as exercises. Exams are plaintext on the server, so
sharing touches no key material. The exam is shared **as stored**, including the header's teacher
name, class, course name, date and logo; the confirmation says so. Never shared: `course_id`,
retention, results and everything about pupils (students, submissions, scans, scores, statistics).

* **Visibility** is decided only in `backend/app/services/exam_sharing.py` (`shared_with_clause`);
  exercises linked into a shared exam become readable to the viewer through
  `exercise_sharing.readable_clause`, read-only. Sharing an exam also shares the sharer's own
  exercise groups in the library (one consent, listed in the confirmation). Exams with code-withheld
  exercises are refused (`400 ERR_EXAM_SHARE_WITHHELD`).
* **Copy** (`POST /exams/shared/{id}/copy`) creates a new exam of the viewer's whose exercises are
  the viewer's own forks; a foreign exercise is never linked into an exam.
* **Resync** of a forked exam only rewrites the viewer's own exam. It is compare-and-set against the
  reviewed fingerprint (`409 ERR_EXAM_SOURCE_CHANGED`), refuses to overwrite local edits without
  confirmation (`409 ERR_EXAM_LOCALLY_MODIFIED`), keeps the rows of exercises that already have scores
  (the browser computes that set in both storage modes) and never deletes a version with submissions,
  so results are never touched.
* Account deletion unshares the account's exams; trashing an exam ends its share.

### Result sharing with students (issue #207)

A teacher can hand each pupil their graded exam PDF through a personal link (`/result#<id>.<token>`), printed as a QR code on a slip. The design keeps the server blind: it stores a ciphertext it can never open. Full design: [dev/result_sharing.md](dev/result_sharing.md).

* **What the server stores** (`result_shares`): the AES-256-GCM ciphertext of the PDF (in the `shares` blob kind or a column, like scans), the SHA-256 of the lookup secret (`lookup_hash`), the protection factor (`none`, `sticker` or `code`), the random Argon2id `kdf_salt`, the IV, the expiry, the language of the last message sent with the link (`de`/`en`) and the pupil's opaque version-2 pseudonym (`student_key`, the exam-keyed HMAC of §3). No name, no plaintext, no key.
* **What never reaches the server:** the token (16 random bytes, held in the link fragment, which browsers do not send) and the code or sticker key. The content key is `HKDF(token [‖ Argon2id(code, kdf_salt)], salt = share id)`, and the lookup secret is a second, independent HKDF output of the token. The ciphertext is bound to its share id as additional data. Without the link, even the ciphertext cannot be fetched; with a second factor, a forwarded link alone does not open the PDF, and Argon2id makes guessing the 40-bit code offline expensive. Sealing and opening both happen in the browser; the pupil's page decrypts locally and offers the download.
* **Unauthenticated data endpoint.** `POST /api/v1/shares/{id}/open` needs no session (the pupil has no account). It is rate-limited to 120 requests per minute and IP, compares the lookup hash, and answers an unknown, expired, revoked or wrong-lookup request with the same `404 ERR_SHARE_NOT_FOUND`, so links cannot be enumerated. The pupil's IP address is processed only for the rate limit and not stored; the backend writes no access log. The page sets `noindex` and `no-referrer`.
* **Hybrid mode.** Results of a `hybrid` account stay in the browser, with one deliberate exception: the teacher's act of sharing uploads the graded PDF, encrypted, to the server. It is the only path on which result data (ciphertext only) reaches the server in `hybrid` mode, and the sharing dialog says so. The endpoints are therefore not gated by `server_results`.
* **Retention.** The teacher picks 7, 14, 30 or 90 days (`RESULT_SHARE_EXPIRY_DAYS`, default 30 in the dialog, also shown by `GET /privacy/retention` as `result_share_max_days`). The retention job deletes expired shares and sweeps orphaned files. Revoking a link (one pupil, one link or all links of an exam) deletes the ciphertext at once. Deleting the exam or the pupil revokes the links, and deleting the account drops them with the cascade. Sharing a pupil again replaces the old link. Shares are **not** captured into the trash: a restored exam must not revive links.
* **Filled criterion sheets (issue #427).** A sheet use's PDFs go the same way: same sealing, factors, endpoint and retention. The row names the course (already plain on the server) and an opaque `scope_key` (HMAC of the sheet use under the account's sticker key) instead of an exam; `student_key` is the HMAC of the roster student's id under the same key. The server can tell that the same pupil got sheets of several uses of the teacher's courses, not who they are or which grade item it was. Deleting the course drops its links; deleting the use or the student revokes them. No objections on sheets.
* **Recorded in:** [records of processing](records_of_processing_art30.md) and the [DPIA](dpia_art35.md) (risk R15).

#### Grading review (issue #226)

Pupils can object to the grading of each (sub)exercise through their result link, and the teacher answers under the same link. Full design: [dev/grading_review.md](dev/grading_review.md).

* **Sealed objections and replies on the server** (`result_share_reviews`): AES-256-GCM ciphertext under `K_review = HKDF(content key, salt = share id)`, plus timestamps (submitted, opened, replied). Max. 500 characters per item. The server cannot read them; with factor `sticker` or `code` a third party that only carried the link cannot read or forge an objection. With factor `none` whoever holds the link can, the same trust as reading the result. They die with the share (expiry, revocation, re-share, exam or account deletion). A promised deadline holds: after an admin blocks the `objections` module, links already sent keep accepting objections until then, and the teacher can still read and answer them; new links get no deadline.
* **Wrapped share keys.** New shares store `wrapped_key`: token and content key sealed under `K_wrap`, derived from the account's data key, so only the owning teacher can update the share in place (`PUT …/content`) or put the link into the reply mail. The server cannot unwrap it. Shares made earlier have none and stay readable but cannot be updated.
* **Public write endpoints.** `POST /api/v1/shares/{id}/review` and `…/review/withdraw` need no session, are limited to 30 per minute and IP, require the lookup secret and answer every failure with the same `404 ERR_SHARE_NOT_FOUND`. The pupil's IP is processed only for the rate limit: the audit entry (`REVIEW_SUBMITTED`, in the teacher's name) carries no address hash.
* **Results record.** "Send reply" also saves a `GradingReviewRecord` (`grading_reviews` on the server, IndexedDB in `hybrid`), sealed client-side like a score and gated by `server_results` on the server. It outlives the link and is part of the personal exam data: it goes through the storage mover, trash, archives, the subject access export and the submission and exam cascades.
* **Teacher notification mail.** Per objection the server mails the teacher (switch `teachers.review_mail`, on unless turned off in the settings): the exam title and a link into the app. No pupil name, pseudonym or objection text. The pupil's reply mail goes through the result mail path (address from the sealed student record, not stored; delivery status as above).
* **Exported PDFs** can print the thread ("Print grading review"); that is a readable export under the teacher's control, like the graded PDF itself.

### Team sign-up links (issue #434)

Pupils form their own teams for a criterion-sheet use through one class link (`/teams#<id>.<token>`), behind the per-account switch `student_signup` (on by default; off, or with the `team_signup` module blocked by an admin, a new link answers `403 ERR_FEATURE_NOT_ALLOWED` and an existing one the uniform 404, while the teacher's app still takes over the waiting teams and can close it). Full design: [dev/team_signup.md](dev/team_signup.md).

* **What the server stores** (`team_signup_*`): the sealed header (names of the pupils not yet in a group, size limits, the teacher's question), the token wrapped under `K_wrap`, the SHA-256 of the lookup secret, opaque per-link handles of the pupils already in a team (`HMAC(K_sticker, …)`), SHA-256 hashes of one-time codes and the sealed teams waiting to be added. No name in plaintext, no key.
* **Graded pupils** are never on the link: their names stay out of the header and their handles are claimed.
* **Who can read what.** Anyone holding the link can read the names of the pupils without a group (the teacher is told so when opening the link). With one-time codes on, the server serves the sealed names only together with a valid, unspent code, so the link alone shows nothing; a server breach plus the link would still expose them. A submitted team is served only to the teacher. The server cannot read either.
* **Public endpoints.** `POST /api/v1/signups/{id}/open` (120 per minute and IP) and `…/submit` (30 per minute and IP, sized for a class behind one school address) need no session, require the lookup secret and answer an unknown, expired, closed, wrong-lookup or switched-off link with the same `404 ERR_SIGNUP_NOT_FOUND`. The pupil's IP is processed only for the rate limit; the page sets `noindex` and `no-referrer`.
* **Hybrid mode.** Waiting teams are an inbox: the teacher's browser adds them to the plan, which then follows the account's mode, and deletes them on the server.
* **Retention.** The deadline is at most 90 days; closing the link, expiry (retention job) and deleting the course delete link, claims, codes and waiting teams. Never captured into the trash.

### Error reports from the student pages

When the result page or the team sign-up page fails in a way it cannot recover from (after its retries), the pupil's browser sends one anonymous report per page load to `POST /api/v1/client-reports` (no session, no cookies, 20 per minute and IP). It contains only: which page (`result`/`teams`), which stage failed, the error type and message with URLs cut to their path and link ids and quoted text removed, the HTTP status, browser family and major version plus operating system (for example "Safari 16 iOS 16", never the full user agent) and the app version. Never the link, fragment, code, names or the address bar. The server writes one log line without the client address and stores nothing; the line ages out with the container logs. Purpose: telling a failing link apart from a failing browser, which a teacher cannot see. The pupil's IP is processed only for the rate limit.

### Result delivery by e-mail and Artemis (issue #209)

Two more ways to hand a pupil their result, behind the per-account switch `result_delivery` (on by default like the other switches; off answers `403 ERR_FEATURE_NOT_ALLOWED`). Full design: [dev/result_sharing.md](dev/result_sharing.md#delivery-channels).

* **The link goes through the server, so it never opens alone.** E-mail and Artemis carry only the `sticker` and `code` factors: the server (and Artemis) see the link token, never the second secret, so they still cannot derive the content key. **Exception, by the teacher's explicit choice:** with "Put the key or code into the message" (off by default, warned in the dialog and the preview) the second secret travels in the same message, so the server, the mail provider and Artemis could open the exam; it exists for students who lost their key.
* **E-mail** (`POST /api/v1/integrations/mail/results`): the browser sends address, link, expiry and, only when the teacher opted in, the key (`^[A-Z0-9-]{1,16}$`); the server builds the mail from a fixed text (the exam or sheet title is the only text the teacher writes) and hands it to `SMTP_HOST`. Only this installation's `/result#…` links are accepted; only pupils with a live link of that exam or sheet are mailed; at most 100 recipients per request, a number of requests per hour and account that follows the daily limit (70 by default), and `RESULT_MAILS_PER_TEACHER_PER_DAY` (default 250) mails per account and day (those the mail server refuses do not count), both counted under a SHA-256 of the account id, for one hour and 24 hours. Addresses and links are neither stored nor logged; only each pupil's delivery status is kept (below).
* **Artemis** (`/api/v1/integrations/artemis/*`): a relay to the hosts in `ARTEMIS_ALLOWED_HOSTS`, calling four fixed endpoints (course students, with the older path as fallback for older Artemis versions; direct chat; file upload; message) with the teacher's Artemis token as bearer. Token, ids, messages and files are passed through in memory and never stored or logged; upstream 401/403 become `400 ERR_ARTEMIS_AUTH`, so the app never mistakes them for its own session. In **PDF mode**, which the teacher chooses explicitly, the graded PDF crosses the server in plaintext and stays stored in Artemis; it is the one path on which a readable result passes the server, and the preview says so.
* **Delivery status and bounces (issue #221).** The server keeps, per exam, pupil (only the version-2 pseudonym `student_key`) and channel, whether the message is waiting, was sent, failed, delayed or bounced, or whether that is unclear, with an address-free reason (an SMTP status such as `5.1.1`, a code such as `QUOTA`, or the relay's error text) and, for mails, a random token that is also the mail's Message-ID (`result_deliveries`). It holds no address, name or link and follows no storage mode, like `result_shares`. Retention deletes rows `DELIVERY_STATUS_RETENTION_DAYS` (30) after their last change (`delivery_status_days` on the privacy page). Result mails are sent from a **dedicated result mailbox** (`RESULT_MAIL_*`, its own SMTP login), and bounces are read only from it, never from the sender's inbox. They contain pupils' addresses: they are parsed in memory, never stored or logged, and deleted from the mailbox once handled. A bounce that arrives after the teacher's share dialog closed is forwarded to that teacher, who sent the mail and knows the address; only delivery reports count as bounces. Every other message (a pupil's reply, an out-of-office answer, a report on no known result mail) changes no status, is forwarded to `SMTP_FROM_EMAIL`, the operator's mailbox, and deleted from the result mailbox. The mailbox password (`RESULT_MAIL_PASSWORD`, for SMTP and IMAP) is a secret of the same class as `SMTP_PASSWORD`.
* **Pupil e-mail addresses** are a sealed field of the student payload (`email`), encrypted like the name and following the account's storage mode.
* **Mebis** has no network path: class lists are read from an exported CSV in the browser, and graded PDFs go back as a feedback ZIP in the readable export.

### Layout reports (issue #134)

"Report layout problem" (exam preview, exercise editor) is a deliberate plaintext disclosure to the
admins, with a mandatory consent tick per report (never remembered). Publication as a
public GitHub issue is a separate, optional tick (off by default, stored as `allow_publication`); without
it the admin page shows a warning instead of the GitHub text. `POST /layout-reports` stores in
`layout_reports` / `layout_report_files`: both LaTeX documents, the previewed PDFs, the resource and
logo bytes, the compile error, the teacher's description, engine and app version, the exam/exercise
title (admin-only) and the reporter's account id. No student data is collected. This is the one
`/admin/*` surface that shows teaching content, and only what the teacher chose to send.

- Unencrypted at rest (the admin must read it). Rows cascade with the reporter's account; retention
  drops every report `LAYOUT_REPORT_RETENTION_DAYS` (90) after submission; admins can delete earlier.
- Admin mail carries only a count and a link; the reporter's "resolved" mail carries only the date,
  the kind and the admin's optional note, never content or title.
- The admin page builds a GitHub Markdown text (`lib/layout-report/markdown.ts`) from an allow-list
  (`publicText.ts`): the description as typed, engine, app version and date, the kind of each TeX error
  and the LaTeX of the exercises with their titles, ids and included file names. The exam's public LaTeX
  is generated a second time from placeholders for all header fields and writing space texts
  (`exam-public.tex`, `exam-solution-public.tex`, sent only with the publication tick). An error
  position is published only as a line of that public file. The reporter's e-mail address is replaced
  where it occurs. Everything else reads "left out"; the stored report is complete, and the page asks
  the admin to check the text and not to attach the PDFs.
- Files are served through `resource_response` (only PDF/PNG/JPEG inline, `nosniff`, sandbox CSP).
  Quota: `LAYOUT_REPORTS_PER_TEACHER_PER_DAY` via a hashed key in `ephemeral_store`, 429 without
  `Retry-After`; body limit `BODY_LIMIT_LAYOUT_REPORT` (30 MB).

### LaTeX error help (issue #168)

Below every compile error the app explains typical TeX errors locally and offers a prompt for an
external AI chat, which the teacher copies to the clipboard. The app makes no network call for it (only
the authenticated bundled-asset fetch it already uses). The prompt holds the error lines, the log tail,
the preamble package lines, template definitions and the names of the attached files; the affected exercise's LaTeX only after an
explicit opt-in tick (off by default). Header fields (teacher name, class, date, info text, exam notes)
and student data are never included: they are left out of preamble and code excerpts (every line of a multi-line argument, such as a two-line info text), and redacted in the
log too (their values wherever they appear, and the rest of any log line naming a header macro). Pasting it into a third-party AI is the teacher's own disclosure; the dialog says so.

The exercise editor's "Create AI prompt" works the same way: it combines the teacher's request with the
template commands, package names, attached file names and (ticked by default, can be unticked) the
current exercise code, for the clipboard only. It holds exercise content, never student data.

---

## 4. DevTools Security & Session Hygiene Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Page as SvelteKit App
    participant Memory as JS RAM (sessionStore)
    participant IDB as IndexedDB (Examance)
    participant Server as Backend API

    User->>Page: Login (Email & Password)
    Page->>Server: POST /auth/login (httpOnly cookie set)
    Page->>Memory: Derive Master Key & Session Key in RAM
    Page->>IDB: Read & Decrypt Encrypted Payloads (AES-256-GCM)

    Note over Page,IDB: Active Session (Data Unlocked in Memory)

    User->>Page: Lock Session (signs out) / Inactivity Timeout (60 min, keeps the server session for a resume)
    Page->>Memory: Wipe Crypto Keys & Nonce from RAM
    alt Storage Policy == 'all-server'
        Page->>IDB: Wipe IndexedDB (wipeDatabase())
        Note over IDB: Empty, except stray local results and browser trash (only copy until moved, #450)
    else Storage Policy == 'hybrid'
        Note over IDB: IndexedDB contains only encrypted Uint8Array blobs
    end

    Note over User,IDB: Inspection via DevTools (F12 -> Application -> Storage -> IndexedDB)
```

On lock the key bytes the tab holds are overwritten with zeros, not only dropped
(`stores/session.ts`), and every tab's wrapping key is deleted, so a sealed copy left in
`sessionStorage` can no longer be opened. **One account per tab:** every API call names the account the
tab holds keys for (`X-Expected-Account`, the account id). When the session cookie now
belongs to another account, for example after another tab signed in as someone else,
the server answers `409 ERR_ACCOUNT_MISMATCH` and the tab locks instead of writing that
account's data under the wrong key.

---

## 5. Storage Modes, Data Migration & Sharing

Two storage modes remain (issue #47). The `all-local` mode and the local
passphrase login (no account) were **discontinued**: every user signs in with a
server account.

* `all-server`: exams, exercises **and results** (students, submissions with
  scans, scores) live on the server. Student data is client-side encrypted;
  exams, exercises, course titles and `total_score` are plaintext (§3, "What the
  table means per location").
* `hybrid`: exams and exercises live on the server; student data, submissions,
  scans and scores live only in this browser, encrypted in IndexedDB.
  The exceptions are result sharing with students (the graded PDF a teacher shares leaves the browser as ciphertext only, §3 "Result sharing with students") and team sign-up links (waiting teams and the free pupils' names, sealed, §3 "Team sign-up links").

**The mode belongs to the account.** It is stored on the server
(`teachers.storage_mode`) and has no default: on first sign-in the user must
choose in a non-dismissible settings modal, and every browser of the account
follows it. The manifest row in IndexedDB (`lib/db/workspace.ts`) and the
`bg_storage_policy` boot cache mirror it; `commitStorageMode(mode, token)` accepts
only a token armed by the workspace layer. Which modes and features an account
may use comes from `GET /user/capabilities` (`backend/app/services/capabilities.py`).
An admin sets three switches per account (issues #53, #65), and all are enforced:

* `server_results`: the `all-server` mode is allowed (`hybrid` always is). The
  server refuses result *writes* (students, submissions, scores) with
  `403 ERR_FEATURE_NOT_ALLOWED` for an account that has the switch off and is not
  currently in `all-server`; reads and deletes are never refused, because the
  move and erasure need them. For a `hybrid` account with the switch on it
  answers `503 ERR_RESULTS_IN_BROWSER`. This is a safeguard for the app's own
  saves: the app announces a move or an erasure on each request, and the server
  turns away results sent without it (dev/storage_modes.md "The server follows the mode").
* `server_latex`: server-side LaTeX compilation (`POST /compile/latex/jobs`); without it
  the app compiles in the browser.
* `exercise_sharing`: sharing own exercises with, and browsing, copying and
  resyncing exercises, exams and criterion sheets from, other accounts (§3 "Exercise sharing",
  "Exam sharing").
* `result_delivery`: sending result links by e-mail and results through
  Artemis (§3 "Result delivery by e-mail and Artemis").

Exams and exercises always live on the server and have no switch. An account whose
stored mode is no longer allowed opens in `needs-choice`, and the choice moves its
results into the browser first (`docs/dev/storage_modes.md`); nothing is lost and
nothing is deleted by the revocation itself.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Mover as resultsMover.ts
    participant IDB as Browser IndexedDB
    participant Server as Backend API

    User->>Mover: Request switch (optional .bgproj backup first)
    Mover->>Mover: Refuse if offline-queue writes are pending ("send now" first)
    loop per exam
        Mover->>Server: Read or write results in place (idempotent upserts)
        Mover->>IDB: Write or read the other side
        Mover->>Mover: Verify counts
    end
    Mover->>Server: Set account mode (only after ALL results arrived)
    Mover->>User: Keep or delete the old copy? (asked every time)
    alt to browser (hybrid)
        Mover->>Server: POST /user/purge-server-student-data
        Server-->>Mover: Soft-delete (7-day grace)
    else to server (all-server)
        Mover->>IDB: Clear local copy
    end
    Mover->>User: Reload (other tabs were blocked and reload too)
```

**Fluent move instead of a gate.** The earlier flow (forced export, wipe,
re-import) is gone. `resultsMover.ts` moves results in place, per exam, with
idempotent upserts and count verification. The account's mode changes only after
every result has arrived, so an interrupted move leaves the old mode and its
data intact and can be repeated. Afterwards the user decides each time whether to
keep or delete the old copy; the server copy is soft-deleted with the existing
7-day temporary retention and is not placed in the trash (the move is a deliberate
decision, not a delete to undo). Results the teacher deleted shortly before and that
still wait in the server's trash move into this browser's trash, sealed, for their
remaining days; the server erases exactly the entries the browser read back. The retention run stamps the live exam when it
erases such rows (`exams.results_purged_at`, a timestamp only, no content), which the
account export reports. Deletes the teacher makes afterwards are restorable from the
Trash page (issues #125 and #196; the old Settings card "Restore results deleted from
the server" is gone). A move is refused while offline-queue writes are
pending, and other tabs are blocked during it. An `all-server` browser that still
holds local results (a former hybrid browser) shows a banner offering to upload
them; in `hybrid` mode a browser without results shows a hint that results live
only in the browser where they were recorded. The older bug this design avoids:
the original handler was `confirm()` -> `wipeDatabase()` -> set mode -> reload and
destroyed local data without uploading it.

**Owner binding.** The manifest records who the workspace belongs to (an account
on a backend) and a canary sealed under that account's data key. After every
unlock, `openWorkspace()` checks the canary and the account and backend. A
session that does not own the workspace sees a blocking screen instead of the app:
nothing is read or written; hybrid results are never touched without a confirmed
reset. Offline-queue entries are bound to the `workspaceId` they were made in and
are never replayed into another one. Details: `docs/dev/storage_modes.md`.

**Legacy local data.** A browser that still holds data from the discontinued local
mode (no account) shows a screen saying it cannot be opened; the user may delete
it and continue. There is no migration, and the former sign-in adoption exception
(`adoptServerStorageIfPristine`) no longer applies because the mode comes from the
account.

### Archives (`.examance`, `.examance-exam`; formerly `.bgproj`)

The archive is a password envelope (Argon2id + AES-GCM). Binaries are
base64-encoded; earlier, scans and annotations were lost on export. Scans and
annotations now travel **decrypted inside the envelope**, as names, scores and
resources already did, and are re-sealed under the importer's key on import. The
archive is therefore only as strong as its password, and archives can be shared
between teachers and accounts. Treat an archive as student data. The two
extensions name the scope (whole workspace or one exam); the format is the same,
and old `.bgproj` files still import.

The plaintext ZIP exports (exam, exercise library) can be imported again
(issue #145). Their `manifest.json` and exercise folders hold exam settings and
exercises only; the importer never reads students, scans, scores or the logo
from a ZIP, even when the exam ZIP also contains graded PDFs.

*Without exercise texts* (an option of the backup format in the export dialog) exports exams, students,
scans, annotations, scores, exercise names, points and MC answer keys, but no
LaTeX code and no resource files. Imported exercises are marked `code_withheld`:
exams show a "Results only" notice, grading and statistics work, compiling,
editing and building OMR answer-sheet templates are disabled, and the exercise
library hides them.

**Exam logos travel with their exam** in both kinds of archive (`examLogos`, payload version 3):
each exam's setting plus the bytes it printed, its own file or the account logo it followed. On
import every created exam (copies included) gets the same header: it keeps following the
importer's account logo only when that is byte-identical, otherwise the archived file (or "no
logo") is pinned on the exam. A kept exam keeps its own logo. Older archives carry no logos; their
exams follow the importer's account logo.

**Exams carry their LaTeX packages** in both kinds of archive: an exam's own additions are a field
of the exam record, and an exam that followed its account also carries the account's list
(`accountLatexPackages`). On import such an exam keeps following the importer's account when the
two lists match, otherwise the archived account list becomes the exam's own additions.

**Import resolves collisions before it writes.** `decryptArchive()` opens the
envelope and touches nothing — a wrong password costs nothing, where the old
flow called `clearAllTables()` *before* checking it. `detectConflicts()` then
compares the archive against whatever the target store already holds and the
teacher decides per record: keep existing, take the archive's version, or import
as a copy. Copies are refused for students and submissions, because a duplicate
pseudonym is a data-protection problem rather than a convenience. Only then does
`applyArchive()` write, under the **live** session key — never the archive's,
which the vault cannot re-derive.

---

### Raw exports (plain ZIP, issue #82)

The exam export ("Export" on an exam, format "Readable ZIP") and the exercise-library export are built
**entirely in the browser** (`frontend/src/lib/export/`) and are **not encrypted**. The exam
ZIP can hold graded scans with annotations, names, scores, grades (summary PDF, `grades.csv`)
and the LaTeX source; results are read through the repositories of the account's storage
mode, so hybrid results never pass through the server. A `grades.csv` text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so a spreadsheet never runs a student name as a formula. Each exam export is recorded with
`logExportAction`, and the dialog states that the file contains personal data in plain text.
After the download the file is outside Examance's protection and the teacher is responsible
for it. The exercise export holds only authored content (LaTeX, resource files, bundled
assets), which the server already stores in plaintext.

## 6. Data Loss Prevention Guards

### Internal Route Navigation Interceptor
SvelteKit `beforeNavigate` in `+layout.svelte` checks `sessionStore.isDirty`:
- If `isDirty` is true when clicking navigation links, the user is prompted to confirm before leaving.
- Prevents accidental loss of unsaved exercise edits or exam configurations.

### Canvas Grading Annotation Guard
In `exam/[id]/grade/+page.svelte`:
- Drawn pen strokes (`currentStrokes`) are tracked in component state.
- Navigating between student booklets (`prevStudent()` / `nextStudent()`) prompts the user if unsaved canvas annotations exist.
- Saving writes the encrypted `annotationCt` through `submissionRepository` (hybrid: into `db.submissionBlobs`, issue #414) and resets dirty state.
