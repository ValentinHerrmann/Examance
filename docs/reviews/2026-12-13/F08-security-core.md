# F08 — Security core (frontend crypto, vault, session, storage modes, auth flows)

Reviewer scope: every non-test file listed below, read in full. Background read first: `docs/data_flow_and_security.md`, `docs/dev/session_key_wrap.md`, `docs/dev/storage_modes.md`. Cross-checked outside the slice where a finding depends on it: `lib/archive/packer.ts`, `lib/api/keyEnvelopes.ts`, `lib/utils/urlToken.ts`, `static/_headers`, `routes/settings/+page.svelte`, `routes/+layout.svelte`, `backend/app/services/webauthn.py`, `backend/app/routers/webauthn.py`, `backend/app/routers/auth/recovery.py`.

Items excluded on the coordinator's instruction (already reported elsewhere) are not repeated here, nor is the BRIEF's global known list.

## Coverage

All files read completely (12,228 lines total). Nothing unfinished.

| File | Lines |
|---|---|
| hooks.client.ts | 10 |
| lib/auth/passkeyAutofill.ts | 46 |
| lib/auth/passkeyDevice.ts | 43 |
| lib/auth/unlockTrace.ts | 11 |
| lib/components/security/EnvelopeChangedDialog.svelte | 35 |
| lib/components/security/FactorCard.svelte | 33 |
| lib/components/security/FactorChooser.svelte | 146 |
| lib/components/security/FactorMeta.svelte | 30 |
| lib/components/security/FactorSummary.svelte | 55 |
| lib/components/security/LockoutNotice.svelte | 42 |
| lib/components/security/PasskeyEnrollDialog.svelte | 66 |
| lib/components/security/PasskeyManager.svelte | 236 |
| lib/components/security/PasswordFactor.svelte | 44 |
| lib/components/security/PasswordFactorCard.svelte | 156 |
| lib/components/security/RecoveryFactorCard.svelte | 80 |
| lib/components/security/RecoveryUnlockDialog.svelte | 125 |
| lib/components/security/SecuritySection.svelte | 47 |
| lib/components/security/SetupCodesDialog.svelte | 96 |
| lib/components/security/SigningInStep.svelte | 25 |
| lib/components/security/TotpEnrollDialog.svelte | 106 |
| lib/components/security/TotpFactor.svelte | 66 |
| lib/components/security/TotpFactorCard.svelte | 109 |
| lib/components/security/VaultUnlockStep.svelte | 158 |
| lib/components/security/index.ts | 17 |
| lib/components/unlock/AuthCard.svelte | 24 |
| lib/components/unlock/MaintenanceSignInNotice.svelte | 21 |
| lib/components/unlock/MaintenanceSignInPaused.svelte | 33 |
| lib/components/unlock/OldAddressPasskey.svelte | 21 |
| lib/components/unlock/RecoveryStep.svelte | 58 |
| lib/components/unlock/ResumeStep.svelte | 105 |
| lib/components/unlock/UnlockForm.svelte | 127 |
| lib/crypto/aesGcm.ts | 142 |
| lib/crypto/argon2Core.ts | 56 |
| lib/crypto/hex.ts | 13 |
| lib/crypto/hmac.ts | 8 |
| lib/crypto/keyDerivation.ts | 249 |
| lib/crypto/keyEnvelope.ts | 276 |
| lib/crypto/pseudonymCore.ts | 58 |
| lib/crypto/pseudonymKey.ts | 35 |
| lib/crypto/recordCodec.ts | 268 |
| lib/crypto/sessionKey.ts | 29 |
| lib/crypto/sessionMaterial.ts | 41 |
| lib/crypto/sessionWrap.ts | 160 |
| lib/crypto/sri.ts | 53 |
| lib/crypto/stickerKey.ts | 61 |
| lib/db/db.ts | 353 |
| lib/db/dbEncryption.ts | 354 |
| lib/db/decryptGuard.ts | 38 |
| lib/db/hygiene.ts | 148 |
| lib/db/migrations.ts | 4 |
| lib/db/schema.ts | 964 |
| lib/db/submissionRows.ts | 84 |
| lib/db/workspace.ts | 404 |
| lib/services/archiveService.ts | 126 |
| lib/services/examSync.ts | 190 |
| lib/services/exampleData.ts | 94 |
| lib/services/keyEnvelopeService.ts | 591 |
| lib/services/offlineQueue.ts | 275 |
| lib/services/passkeyRegistration.ts | 45 |
| lib/services/pseudonymRekey.ts | 265 |
| lib/services/resultsMover.ts | 438 |
| lib/services/secondFactor.ts | 61 |
| lib/services/storageModeSwitch.ts | 68 |
| lib/services/trainingDonation.ts | 217 |
| lib/stores/archiveReport.ts | 23 |
| lib/stores/capabilities.ts | 257 |
| lib/stores/conflictPrompt.ts | 22 |
| lib/stores/examChanges.ts | 75 |
| lib/stores/helpStore.ts | 53 |
| lib/stores/httpErrorStore.ts | 76 |
| lib/stores/listSections.ts | 25 |
| lib/stores/loginLockout.ts | 44 |
| lib/stores/maintenanceStore.ts | 169 |
| lib/stores/navigationStore.ts | 78 |
| lib/stores/omrSettings.ts | 84 |
| lib/stores/penInput.ts | 39 |
| lib/stores/previewFlow.ts | 192 |
| lib/stores/project.ts | 45 |
| lib/stores/session.ts | 485 |
| lib/stores/shell.ts | 61 |
| lib/stores/storagePolicy.ts | 178 |
| lib/stores/theme.ts | 50 |
| lib/stores/trainingDonation.ts | 48 |
| lib/stores/vaultIntegrity.ts | 26 |
| lib/stores/versionStore.ts | 126 |
| lib/stores/viewport.ts | 40 |
| lib/stores/workspaceState.ts | 19 |
| lib/stores/workspaceSync.ts | 36 |
| lib/webauthn/client.ts | 223 |
| routes/delete-account/+page.svelte | 120 |
| routes/forgot-password/+page.svelte | 70 |
| routes/register/+page.svelte | 82 |
| routes/reset-password/+page.svelte | 325 |
| routes/unlock/+page.svelte | 685 |
| routes/verify-email/+page.svelte | 133 |

## Findings

### HIGH

**1. HIGH · data loss · CONFIRMED** — `frontend/src/lib/db/hygiene.ts:40,48` (with `lib/db/workspace.ts:293-300`)
- Defect: `lockSession` wipes every `vaultTables` table (keeping only the audit log) whenever the published storage mode is `all-server`, but `workspace.ts decide()` publishes `all-server` even when this browser still holds local-only results (the documented "stray local results" banner case, e.g. a browser that was hybrid before the account switched elsewhere) and local trash.
- Failure scenario: Teacher grades in hybrid on laptop A, switches to all-server from laptop B (results moved from B's copy only, or A never moved). On A, sign-in shows the stray-results banner; the 60-minute idle lock or a sign-out then runs `lockSession`, which clears `students`/`submissions`/`exerciseScores`/course tables/trash on A. Those rows existed nowhere else; they are gone with no prompt.
- Fix: in `lockSession`, before wiping under `all-server`, ask `localOnlyCount()`/`localResultCount()` (`workspace.ts:78-89`, the keepers) and keep `localResultTables()` plus trash when anything local-only remains (or skip the wipe and leave the banner to drive a move). Add a regression test: all-server mode + stray local student row + `lockSession` keeps the row.

### MEDIUM

2. **medium** — Security/privacy finding, tracked in a private security advisory (A04).

3. **medium** — Security/privacy finding, tracked in a private security advisory (A04).

4. **medium** — Security/privacy finding, tracked in a private security advisory (A04).

5. **medium** — Security/privacy finding, tracked in a private security advisory (A04).

**6. MEDIUM · data loss · CONFIRMED** — `frontend/src/lib/services/resultsMover.ts:425-429` (`deleteOldCopy`) vs `255-320` (`moveRoster`, `moveGradebook`, `moveParticipation`)
- Defect: the move skips course rows whose course no longer exists on the server ("stay behind"), but `deleteOldCopy` then clears all `courseResultTables`, including those skipped rows.
- Failure scenario: hybrid teacher with a local roster/gradebook for a course that was deleted (or not yet synced) on the server switches to all-server and picks "delete old copy": the skipped rows are erased although they were never uploaded. Same rule the mover already applies to exams (`movedExams` only) is missing for courses.
- Fix: collect the ids of course rows actually uploaded and verified and delete only those; leave the rest (and surface them like stray results).

7. **medium** — Security/privacy finding, tracked in a private security advisory (A03).

### LOW

**8. LOW · data loss · CONFIRMED** — `frontend/src/routes/reset-password/+page.svelte:121-139, 230-247`
- Defect: when a PRF passkey satisfied the second factor, `passkeyUnwrap` is set and the key stage hides the recovery-code field; if `openWithPasskey` then fails (passkey has no wrap — the "heal" case the unlock page handles), the only buttons are "retry the same passkey" (fails again) or "skip".
- Failure scenario: teacher with an unwrapped PRF passkey resets the password; cannot enter the recovery code here and must skip, leaving the password wrap unusable until the next sign-in's recovery step. No permanent loss (the backend keeps the recovery envelope, `backend/app/routers/auth/recovery.py:132-170`), but a scary "data stays sealed" warning and a needless second recovery.
- Fix: on a passkey-open failure clear `passkeyUnwrap` (not the second factor) so the recovery-code field appears, mirroring `passkeyToHeal` on the unlock page.

9. **low** — Security/privacy finding, tracked in a private security advisory (A04).

**10. LOW · verification · CONFIRMED** — `frontend/src/lib/services/resultsMover.ts:248, 278`
- Defect: to-browser roster/gradebook moves verify by row count, not identity (exams are verified by identity; `storage_modes.md` asks for identity).
- Fix: compare id sets as `verifyExam` does.

**11. LOW · data loss · PLAUSIBLE** — `frontend/src/lib/services/pseudonymRekey.ts:385-405` (`mergedStudent`)
- Defect: when several v1 rows collapse onto one v2 key, only the "best" row's sealed fields survive; e-mail, time extension and other per-student fields of the other rows are dropped.
- Fix: merge field-wise (non-empty wins), as `mergeScannedStudent` does for scan ingest.

12. **low** — Security/privacy finding, tracked in a private security advisory (A04).

**13. LOW · race · CONFIRMED** — `frontend/src/lib/auth/passkeyAutofill.ts` (`startPasskeyAutofill`)
- Defect: two calls during the `await supportsPasskeyAutofill()` both proceed; the second overwrites the owner/abort controller without aborting the first conditional request, which then can resolve into a stale handler.
- Fix: set the owner token before the await and re-check it after.

**14. LOW · secret handling · CONFIRMED** — `frontend/src/lib/services/archiveService.ts` (`importArchiveInteractively`)
- Defect: the archive password is read with `window.prompt()` (unmasked, not a password field, no autocomplete control) and errors use `alert()`.
- Fix: a `Modal` with a `TextInput type="password"`.

**15. LOW · data integrity · PLAUSIBLE** — `frontend/src/lib/services/resultsMover.ts` (`writeLocal`)
- Defect: the local primary key `[examId+pseudonymHmac]` can hold both a v1 and a v2 row of the same student when the local copy was re-keyed and the server copy was not (or the reverse); the mover writes without normalising the version.
- Fix: run the rekey before moving to the browser, or key the upsert by `joinKey(row)`.

16. **low** — Security/privacy finding, tracked in a private security advisory (A09).

### NIT / quality / reuse

17. `frontend/src/lib/db/migrations.ts:1-4` — dead file (imported nowhere); its comment "No migrations beyond version 1 yet" is false (Dexie is at v21). Delete.
18. `frontend/src/lib/db/schema.ts:765` — `SubmissionRecord.isPreliminary` is in no codec and read nowhere; the student codec's plain list still carries legacy `piiCt`/`piiIv`. Remove dead fields.
19. `frontend/src/lib/crypto/aesGcm.ts` — `encryptJson(..., customIv)` exists only for `lib/archive/packer.ts` (header nonce IV under a fresh per-archive key: safe today), but the IV-taking API weakens the "never reuse an IV" invariant; `fromBase64url` duplicates `base64ToUint8Array` (keeper: `base64ToUint8Array`).
20. `frontend/src/lib/crypto/keyDerivation.ts` — a note on this file is tracked in a private security advisory (A03).
21. `frontend/src/lib/db/dbEncryption.ts:262-308` — thin pass-through "High-Level CRUD" wrappers and MC-group mirror tracking live in the crypto codec module; imports mid-file.
22. `frontend/src/lib/services/exampleData.ts:87-92` re-implements `archiveService.ts:34-39 describeHttpErrors` verbatim (keeper: export `describeHttpErrors` and reuse it).
23. `frontend/src/lib/components/security/TotpFactor.svelte`, `FactorChooser.svelte` — assign to the non-`$bindable` prop `errorMsg` (Svelte 5 warns; the parent's value wins on the next update).
24. `frontend/src/lib/db/hygiene.ts:134-138` — empty `visibilitychange` listener; delete.
25. `frontend/src/lib/services/resultsMover.ts:323-331` (`hasResultsToMove`) — one sequential `GET /submissions` per exam; use the summaries endpoint or `Promise.all` with a limit.

### Cross-slice note (outside F08, for the owning slice)

- `frontend/src/routes/settings/+page.svelte:196-201` `handleClearAllSessionData` wipes hybrid results after a single confirm (see F11 finding 2); a further aspect is tracked in a private security advisory (A05).

## Clean

- IVs: fresh 12-byte random IV per encryption in `recordCodec`, `sessionWrap`, `keyEnvelope`; the archive packer's caller-supplied IV is a per-archive random nonce under a per-archive key.
- AAD: envelopes bind `teacherId|kind|keyId|v1`; record codecs bind table + row identity; sealed session keys bind the tab; scans/annotations bound to the submission id.
- Keys: KEKs and the per-tab wrapping key are non-extractable; HKDF info strings distinct per kind; Argon2id t=3, m=64 MiB, p=4 with random per-envelope salt; the Argon2 worker transfers and zeroes the password bytes.
- Recovery code: 40 chars x 5 bits from a 32-symbol alphabet, no modulo bias.
- Session wrap: serialized IDB chain prevents a drop racing a re-unlock; duplicate-tab detection; raw keys never persisted.
- `openRecord` marks `decryptFailed`, and `assertEncryptable` blocks re-sealing a failed record.
- Dexie upgrades v9, v12, v21 keep data (v12 leaves unkeyable rows in place, v21 is batched).
- `commitStorageMode` token is armed only in `workspace.ts applyMode`; capabilities reject an account mismatch; `replaceWorkspace` runs in one transaction; `checkOwner` never replaces a workspace with local-only data; account B cannot open account A's workspace (owner binding + canary).
- Offline queue is bound to the workspace id, checks the owner before replay and serialises with a Web Lock.
- Results mover: per-exam identity verification, mode compare-and-set only after all exams, `deleteOldCopy` limited to `movedExams` for exam data (course data: finding 6).
- Mailed tokens (`reset-password`, `verify-email`, `delete-account`) are taken with `takeUrlToken`, which strips them from the address bar and history on mount; `Referrer-Policy: no-referrer` in `static/_headers`. Delete-account does nothing on GET (scanner-safe).
- Unlock page: unverified password text never opens or migrates the vault (`passwordVerified`), the vault-locked path uses `allowMigration: false`, passkey heal only after an envelope or server-checked password proved the DEK, the envelope-changed alarm is surfaced and never swallowed.
- Register/forgot-password show neutral wording (no account-existence oracle); TOTP QR rendered locally; `SetupCodesDialog` cannot be dismissed; `sri.ts` fails closed on a placeholder hash; training donation is dropped on sign-out and consent withdrawal.
