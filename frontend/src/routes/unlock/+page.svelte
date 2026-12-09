<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { t, translate } from "#lib/i18n";
  import { isUnlocked, sessionStore } from "#lib/stores/session";
  import { ApiError, api, refreshSession } from "#lib/api/client";
  import { httpErrorStore } from "#lib/stores/httpErrorStore";
  import { Argon2UnavailableError, prewarmArgon2 } from "#lib/crypto/keyDerivation";
  import { get } from "svelte/store";
  import { Alert, Card, PageShell, Spinner } from "#lib/components/ui";
  import UnlockForm from "#lib/components/unlock/UnlockForm.svelte";
  import ResumeStep from "#lib/components/unlock/ResumeStep.svelte";
  import RecoveryStep from "#lib/components/unlock/RecoveryStep.svelte";
  import {
    EnvelopeChangedDialog,
    FactorChooser,
    LockoutNotice,
    PasskeyEnrollDialog,
    SetupCodesDialog,
    SigningInStep,
    TotpEnrollDialog,
    VaultUnlockStep,
  } from "#lib/components/security";
  import { submitBackupCode, submitPassword, submitPasswordFactor, submitTotp, type AuthStep } from "#lib/api/mfa";
  import { isCeremonyCancelled, isSupported as passkeysSupported } from "#lib/webauthn/client";
  import { loginOptions, type CeremonyOptions } from "#lib/api/webauthn";
  import { forgetPasskeyUnlock, noteOpenedBy, passkeyUnlocksHere, type OpenedBy } from "#lib/auth/passkeyDevice";
  import { startPasskeyAutofill, stopPasskeyAutofill } from "#lib/auth/passkeyAutofill";
  import { timed } from "#lib/auth/unlockTrace";
  import { withinTime } from "#lib/utils/withinTime";
  import { prefetchCapabilities } from "#lib/stores/capabilities";
  import { rememberOldPasskeySignIn } from "#lib/domainMove";
  import {
    codeFactorError,
    signInWithPasskey,
    verifyPasskeyAssertion,
    type PasskeyAssertion,
    type PasskeyUnwrap,
  } from "#lib/services/secondFactor";
  import {
    addPasskeyWrap,
    EnvelopeChangedError,
    EnvelopeFactorMissingError,
    materializeSession,
    openAcceptingChange,
    openWithPasskey,
    openWithPassword,
    openWithRecoveryCode,
    type OpenedVault,
  } from "#lib/services/keyEnvelopeService";
  import { openWorkspace } from "#lib/db/workspace";
  import { runPseudonymRekey } from "#lib/services/pseudonymRekey";
  import { workspaceStatusStore } from "#lib/stores/workspaceState";
  import { ADMIN_HOME } from "#lib/stores/navigationStore";
  import WorkspaceBlocked from "#lib/components/storage/WorkspaceBlocked.svelte";
  import MaintenanceSignInNotice from "#lib/components/unlock/MaintenanceSignInNotice.svelte";
  import MaintenanceSignInPaused from "#lib/components/unlock/MaintenanceSignInPaused.svelte";
  import { maintenancePhase } from "#lib/stores/maintenanceStore";


  let password = $state("");
  let email = $state("");
  let errorMsg = $state("");
  let envelopeDialog: EnvelopeChangedDialog;
  // Lets each open path ask once whether a changed key copy is the teacher's own doing (issue #180).
  const confirmEnvelopeChange = () => envelopeDialog.open();
  let infoMsg = $state("");
  /** Shown above the factor chooser after the authenticator was just enrolled. */
  let factorNotice = $state("");
  let isLoading = $state(false);
  // From the second maintenance reminder on, the server refuses new sessions (issue #130); admins may still sign in.
  let signInPaused = $derived($maintenancePhase === "final" || $maintenancePhase === "down");
  let adminSignIn = $state(false);
  /** Set when a login minted a new recovery code that must be shown once. */
  let pendingRecoveryCode: string | null = $state(null);
  /** Set when the password wrap is unusable (as after a password reset); holds what the recovery dialog needs. */
  let pendingRecovery: { teacherId: string; email: string; role: "teacher" | "admin" } | null =
    $state.raw(null);
  // The sign-in in progress (two of three factors). `password` stays in memory until it finishes, since it unwraps the data key once the session is real; it is never persisted or sent anywhere else.
  let authStep = $state.raw<AuthStep | null>(null);
  let factorErrorMsg = $state("");
  /** Backup codes from a just-completed enrollment, shown once. */
  let pendingBackupCodes: string[] | null = $state.raw(null);
  /** Whether to show the codes: minted steps earlier, they must not appear while the sign-in is finishing. */
  let showSetupCodes = $state(false);
  /** Signed in with nothing that opens the vault (e.g. passkey without PRF plus authenticator). */
  let vaultLocked: AuthStep | null = $state.raw(null);
  // Both factors are in and the vault is opening. Rendered ahead of everything else; otherwise the login form showed for as long as Argon2id took, which read as a failed sign-in.
  let isFinishing = $state(false);
  /** The account being signed in, for the panel that says so. */
  let finishingEmail = $state("");
  const canUsePasskeys = passkeysSupported();
  /** PRF secret from a passkey assertion, held until the vault opens (lets passkey + TOTP skip the password). */
  let passkeyUnwrap: PasskeyUnwrap | null = null;
  // True only once the server accepted `password` in this sign-in. Unsubmitted text would otherwise be used to open the vault and, on an account without an envelope, seal a wrong data key over every record.
  let passwordVerified = false;
  /** The step whose passkey prompt already auto-started: one attempt per step, a cancel must not re-prompt. */
  let passkeyAutoTriedFor: AuthStep | null = $state.raw(null);
  let passkeyPending = $state(false);
  /** A PRF passkey that signed in but has no working wrap; re-wrapped once the vault opens another way. */
  let passkeyToHeal: PasskeyUnwrap | null = $state.raw(null);
  /** Which second factor the enrollment step sets up; a passkey is offered first where the browser can make one (issue #72). */
  let enrollWithTotp = $state(!canUsePasskeys);
  /** True until the mount check knows whether a live server session can be resumed. */
  let checkingSession = $state(true);
  /** A live full-scope session whose data is locked: one factor opens it (docs/dev/fast_reopen.md). */
  let resumeAccount = $state.raw<AuthStep | null>(null);
  /** Set on teardown, so a sign-in that settles after navigation starts no new passkey request. */
  let left = false;

  /** Past this the form shows: a slow or stuck check must never leave the page on a spinner. */
  const RESUME_CHECK_MS = 8_000;

  // A live session resumes; otherwise a device that opened with a passkey before asks for it at once (options fetched alongside the check), and the e-mail field offers passkeys.
  async function checkSession() {
    const options = canUsePasskeys && passkeyUnlocksHere() ? loginOptions().catch(() => undefined) : undefined;
    if (!get(isUnlocked)) {
      try {
        const answer = await timed("resume check", () => withinTime(refreshSession(), RESUME_CHECK_MS));
        if (answer?.status === "ok") {
          resumeAccount = { id: answer.id, email: answer.email, role: answer.role, status: "ok", satisfied: [], available: [] };
        }
      } catch {
        // No live session (401) or offline: the normal sign-in.
      }
    }
    checkingSession = false;
    if (resumeAccount || !canUsePasskeys || (signInPaused && !adminSignIn)) return;
    if (options) await handlePasskey({ auto: true, options: await options });
    else offerPasskeyAutofill();
  }

  /** Passkeys in the e-mail field's autofill, while the form is the thing on screen. */
  function offerPasskeyAutofill() {
    const formShown = !authStep && !isFinishing && !vaultLocked && !resumeAccount && !checkingSession && !pendingRecovery && !showSetupCodes;
    if (canUsePasskeys && !left && formShown && get(workspaceStatusStore).state !== "blocked") {
      void startPasskeyAutofill((result) => void handlePasskey({ assertion: result }));
    }
  }

  async function handleResumed(vault: OpenedVault, via: OpenedBy) {
    const step = resumeAccount;
    if (!step) return;
    if (step.role === "teacher") prefetchCapabilities();
    isFinishing = true;
    finishingEmail = step.email;
    resumeAccount = null;
    try {
      await finishUnlock(step, step.email.trim().toLowerCase(), vault, via);
    } catch (err) {
      isFinishing = false;
      resumeAccount = step;
      throw err;
    }
  }

  // "Not you?": the session ends on the server too, so the full sign-in starts clean.
  async function endResume() {
    await api.post("/auth/logout", undefined, { silentError: true }).catch(() => {});
    resumeAccount = null;
    offerPasskeyAutofill();
  }

  onMount(() => {
    // The password path's Argon2 then starts without loading its WASM.
    const releaseArgon2 = prewarmArgon2();
    void checkSession();
    return () => {
      left = true;
      stopPasskeyAutofill();
      releaseArgon2();
    };
  });


  async function handleUnlock() {
    errorMsg = "";
    infoMsg = "";
    factorNotice = "";
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      errorMsg = translate("auth.unlock.errors.enterEmail");
      return;
    }
    if (!password) {
      errorMsg = translate("auth.unlock.errors.enterPassword");
      return;
    }

    isLoading = true;
    passwordVerified = false;
    passkeyUnwrap = null;
    passkeyToHeal = null;
    rememberOldPasskeySignIn(false);
    stopPasskeyAutofill();
    try {
      // Starting a sign-in demotes the access cookie and clears the refresh cookie, so client state must follow, or an unlocked tab keeps rendering and every request 403s (seen on back-navigation).
      sessionStore.lock();

      // First factor. A correct password no longer produces a session: the server answers with what is still outstanding.
      const step = await submitPassword(normalizedEmail, password);
      passwordVerified = true;

      await handleAuthStep(step);
    } catch (err: any) {
      showInvalidCredentialsPopup(err);
      if (err instanceof ApiError && err.code === 'ERR_ACCOUNT_LOCKED') {
        errorMsg = translate("errors.code.ERR_ACCOUNT_LOCKED");
      } else if (err instanceof EnvelopeChangedError) {
        errorMsg = translate("security.envelope.changedBody");
      } else if (err instanceof EnvelopeFactorMissingError) {
        errorMsg = translate("security.envelope.missingPassword");
      } else {
        // "Failed to fetch" is the browser's opaque network error: the server could not be reached.
        const raw: string = err.message || '';
        errorMsg =
          raw === 'Failed to fetch'
            ? translate("auth.unlock.errors.couldNotReachServer")
            : raw || translate("auth.unlock.errors.unlockFailed");
      }
    } finally {
      isLoading = false;
      offerPasskeyAutofill();
    }
  }

  /** Wrong email or password: the login calls stay `silentError` (other failures are reported inline), but rejected credentials also get the global 401 pop-up (issue #59 follow-up). */
  function showInvalidCredentialsPopup(err: unknown) {
    if (err instanceof ApiError && err.status === 401 && err.code === "ERR_INVALID_CREDENTIALS") {
      httpErrorStore.showError(401, err.message, err.code);
    }
  }

  /** Act on the server's answer: enrolment needed, another factor outstanding, or vault can be opened. */
  async function handleAuthStep(step: AuthStep) {
    factorErrorMsg = "";

    if (step.status === "approval_pending") {
      // The password was right, but no admin has approved this self-registered account yet. The server issued no token; there is nothing to continue.
      authStep = null;
      password = "";
      passwordVerified = false;
      infoMsg = translate("auth.unlock.approvalPending");
      return;
    }

    if (step.status !== "ok") {
      // Enrollment and the second factor are both rendered from `authStep`. The loading step must give way to them: the template checks `isFinishing` first, so leaving it set hid the step for good (seen right after enrolling the authenticator, when the replayed password now needs a second factor).
      authStep = step;
      isFinishing = false;
      return;
    }

    // Asked alongside the envelopes and the KDF; `decide()` takes the answer once the session is this account's.
    if (step.role === "teacher") prefetchCapabilities();
    // Deliberately not stored: there is nothing to render from an "ok" step, and keeping the previous `factor_required` one is what lets the chooser come back — with its error visible — if opening the vault fails.
    isFinishing = true;
    finishingEmail = step.email;
    try {
      await openVault(step);
    } catch (err) {
      isFinishing = false;
      throw err;
    }
  }

  // Recover the data key and start the session. On a pre-envelope account this runs the one-time migration, adopting the old derived key as the data key so nothing is re-encrypted.
  async function openVault(step: AuthStep) {
    const normalizedEmail = step.email.trim().toLowerCase();
    let vault;

    if (passkeyUnwrap) {
      // Signed in without the password. The passkey's PRF secret opens the vault instead, which is the whole reason that secret is asked for during the ceremony.
      const unwrap = passkeyUnwrap;
      passkeyUnwrap = null;
      try {
        vault = await openAcceptingChange(
          () => openWithPasskey(step.id, unwrap.credentialIdB64, unwrap.prfOutput),
          confirmEnvelopeChange,
        );
      } catch (passkeyErr) {
        // A PRF passkey with no usable wrap (never wrapped, or sealed under another passkey's secret): fall back to a server-checked password, else ask, and re-wrap once open. A changed envelope set is the substitution alarm and must surface.
        if (passkeyErr instanceof EnvelopeChangedError) {
          throw passkeyErr;
        }
        console.warn("[Crypto Warning] Passkey could not open the vault:", passkeyErr);
        forgetPasskeyUnlock();
        passkeyToHeal = unwrap;
        vault = null;
      }
      if (vault) {
        await finishUnlock(step, normalizedEmail, vault, "passkey");
        return;
      }
    }

    if (!password || !passwordVerified) {
      // Nothing here can open the vault (no PRF secret, no password), so ask; unwrapping with an empty string used to surface as a bogus "code not valid".
      vaultLocked = step;
      authStep = null;
      isFinishing = false;
      return;
    }

    try {
      // Server-verified, so the one-time migration may run on it.
      vault = await openAcceptingChange(
        () => openWithPassword(step.id, normalizedEmail, password, { allowMigration: true }),
        confirmEnvelopeChange,
      );
    } catch (envelopeErr) {
      if (envelopeErr instanceof EnvelopeFactorMissingError) {
        // The password is correct — the server accepted it — but it no longer opens the stored key. That is what a reset leaves behind, and the recovery code is the way out of it.
        pendingRecovery = { teacherId: step.id, email: step.email, role: step.role };
        authStep = null;
        isFinishing = false;
        return;
      }
      throw envelopeErr;
    }

    await finishUnlock(step, normalizedEmail, vault, "password");
  }

  // Leave for an authenticated session. The session must own this browser's workspace and the account's storage mode is loaded (lib/db/workspace.ts); a blocked workspace stays on this page with an explanation, an unchosen mode is asked for by the root layout.
  async function enterApp() {
    // The session is open: nothing needs the password any more (the PRF secret is dropped once used).
    password = "";
    // A workspace this account does not own stays on this page with an explanation (see template).
    const status = await timed("workspace", () => openWorkspace());
    if (status.state === "blocked") {
      isFinishing = false;
      return;
    }
    // Before any route reads results (issue #177); a failure leaves them at version 1, which keeps working.
    if (status.state === "ok") await runPseudonymRekey();
    await timed("goto", () => goto(status.state === "admin" ? ADMIN_HOME : "/"));
  }

  /** Start the session from an opened vault and leave the sign-in screen. */
  async function finishUnlock(
    step: AuthStep,
    normalizedEmail: string,
    vault: OpenedVault,
    via: OpenedBy,
  ) {
    noteOpenedBy(via);
    if (passkeyToHeal) {
      // The vault was opened by a route that proves the data key (an existing envelope unwrapped, or a server-checked password), so wrapping it for this passkey is safe. Best effort: the sign-in must not fail over it.
      const heal = passkeyToHeal;
      passkeyToHeal = null;
      try {
        await addPasskeyWrap(step.id, vault, heal.credentialIdB64, heal.prfOutput);
      } catch (err) {
        console.warn("[Crypto Warning] Could not store a wrap for this passkey:", err);
      }
    }
    const keys = await materializeSession(vault, normalizedEmail);
    await sessionStore.unlock({
      ...keys,
      email: step.email,
      teacherId: step.id,
      role: step.role,
      mode: "authenticated",
    });

    authStep = null;
    pendingRecovery = null;

    if (vault.newRecoveryCode) {
      pendingRecoveryCode = vault.newRecoveryCode;
    }

    if (pendingRecoveryCode || pendingBackupCodes) {
      // Shown once, and the dashboard waits until they are acknowledged: these are the only copies of the two factors that always work.
      showSetupCodes = true;
      isFinishing = false;
      return;
    }

    await enterApp();
  }

  // Sign in with a passkey, in either factor position. With PRF the assertion also yields the secret that opens the vault, so passkey + authenticator never needs the password.
  async function handlePasskey(
    opts: { auto?: boolean; legacy?: boolean; options?: CeremonyOptions; assertion?: PasskeyAssertion } = {},
  ) {
    // A modal prompt needs the autofill request out of the way; an autofill answer has already ended it.
    if (!opts.assertion) stopPasskeyAutofill();
    // Which error slot to write to. Mid-sign-in the form is not on screen, so a failure reported there would be invisible.
    const inProgress = authStep !== null;
    errorMsg = "";
    infoMsg = "";
    factorErrorMsg = "";
    isLoading = true;
    passkeyPending = inProgress;
    try {
      if (!inProgress) {
        // A passkey-first sign-in never submitted the password field, so its contents are unverified and must not open (or migrate) the vault.
        passwordVerified = false;
        passkeyUnwrap = null;
        passkeyToHeal = null;
        // As in handleUnlock, the new sign-in demotes the cookie, so lock client state, but not while a sign-in is already running (that would discard the step in progress).
        sessionStore.lock();
      }

      const { step, unwrap } = opts.assertion
        ? await verifyPasskeyAssertion(opts.assertion)
        : await signInWithPasskey({ legacy: opts.legacy, options: opts.options });
      // Signed in, but this passkey yields no key: stop asking for it by itself on this device.
      if (!unwrap) forgetPasskeyUnlock();
      // A passkey of the old address signs in once; the layout then insists on a new one (issue #198).
      rememberOldPasskeySignIn(opts.legacy === true);
      if (unwrap) passkeyUnwrap = unwrap;
      await handleAuthStep(step);
    } catch (err: unknown) {
      if (opts.auto && isCeremonyCancelled(err)) {
        // The automatic prompt was declined: the chooser below is the answer, not an error.
        return;
      }
      const text = passkeyFailureText(err, opts.legacy === true);
      if (inProgress) {
        factorErrorMsg = text;
      } else {
        errorMsg = text;
      }
    } finally {
      isLoading = false;
      passkeyPending = false;
      if (!inProgress) offerPasskeyAutofill();
    }
  }

  function passkeyFailureText(err: unknown, legacy: boolean): string {
    // Without related-origin support (e.g. Firefox) the browser refuses the old address's passkey outright.
    if (legacy && err instanceof DOMException && err.name === "SecurityError") return translate("domainMove.legacyUnsupported");
    return (err instanceof ApiError ? err.message : "") || translate("security.passkey.failed");
  }

  /** Passkey first, and only what this browser can actually present. */
  let chooserFactors = $derived(
    authStep
      ? [...authStep.available]
          .filter((f) => f !== "passkey" || canUsePasskeys)
          .sort((a, b) => Number(b === "passkey") - Number(a === "passkey"))
      : [],
  );

  // Message for a failure *after* the server accepted the factor; null when the factor itself failed. Keeps key problems (e.g. Argon2 failing to load) from being reported as a wrong credential.
  function vaultFailureMessage(err: unknown): string | null {
    if (err instanceof Argon2UnavailableError) {
      return translate("security.vaultUnlock.kdfUnavailable");
    }
    if (err instanceof EnvelopeChangedError) {
      return translate("security.envelope.changedBody");
    }
    // The factor was right; sign-in is paused for maintenance (issue #130).
    if (err instanceof ApiError && err.code === "ERR_MAINTENANCE_LOGIN_BLOCKED") {
      return translate("errors.code.ERR_MAINTENANCE_LOGIN_BLOCKED");
    }
    return null;
  }

  /** The password as the second factor, kept in `password` because `openVault` needs it to unwrap. */
  async function handlePasswordFactor(entered: string) {
    factorErrorMsg = "";
    try {
      const step = await submitPasswordFactor(entered);
      password = entered;
      passwordVerified = true;
      await handleAuthStep(step);
    } catch (err: any) {
      showInvalidCredentialsPopup(err);
      const code = err instanceof ApiError ? err.code : "";
      factorErrorMsg =
        vaultFailureMessage(err) ??
        (code === "ERR_ACCOUNT_LOCKED"
          ? translate("errors.code.ERR_ACCOUNT_LOCKED")
          : code === "ERR_STEP_EXPIRED"
            ? translate("security.factors.expired")
            : translate("security.factors.wrongPassword"));
    }
  }

  /** Unwrap the vault after a sign-in that produced no key material. */
  async function handleVaultPassword(entered: string) {
    if (!vaultLocked) {
      return;
    }
    const step = vaultLocked;
    const normalizedEmail = step.email.trim().toLowerCase();
    // Not checked by the server, so never allowed to run the migration: an account without an envelope must sign in with its password once first.
    const vault = await openAcceptingChange(
      () => openWithPassword(step.id, normalizedEmail, entered, { allowMigration: false }),
      confirmEnvelopeChange,
    );
    password = entered;
    // Busy panel before the step is cleared, or the last stretch falls through to the login form again.
    isFinishing = true;
    finishingEmail = step.email;
    vaultLocked = null;
    await finishUnlock(step, normalizedEmail, vault, "password");
  }

  // Unwrap with the recovery code. Deliberately no re-wrap (unlike `handleRecovery`): the wraps are fine and no password was typed, so rewrapping would seal the account under an empty string.
  async function handleVaultRecovery(recoveryCode: string) {
    if (!vaultLocked) {
      return;
    }
    const step = vaultLocked;
    const normalizedEmail = step.email.trim().toLowerCase();
    const vault = await openAcceptingChange(
      () => openWithRecoveryCode(step.id, recoveryCode),
      confirmEnvelopeChange,
    );
    isFinishing = true;
    finishingEmail = step.email;
    vaultLocked = null;
    await finishUnlock(step, normalizedEmail, vault, "recovery");
  }

  /** Second factor: an authenticator code, or a backup code standing in for one. */
  async function handleSecondFactor(code: string, useBackupCode: boolean) {
    factorErrorMsg = "";
    try {
      await handleAuthStep(useBackupCode ? await submitBackupCode(code) : await submitTotp(code));
    } catch (err: any) {
      factorErrorMsg = vaultFailureMessage(err) ?? codeFactorError(err);
    }
  }

  // Enrollment finished: replay the still-held password to turn the enrollment token into a real session and store the key for the first time.
  async function handleEnrolled(backupCodes: string[] | null) {
    // Held, not shown. The recovery code does not exist yet — it is minted when the key envelope is created a few steps from here — and showing the two sets in sequence is what made the second look like a repeat of the first.
    pendingBackupCodes = backupCodes;
    authStep = null;
    // Past the credentials already: the replay must not fall through to the login form either.
    isFinishing = true;
    finishingEmail = email.trim().toLowerCase();
    isLoading = true;
    try {
      const step = await submitPassword(email.trim().toLowerCase(), password);
      passwordVerified = true;
      // With the authenticator confirmed the account has two factors, so the password alone now asks for the second one. The confirmation code is spent; the next code from the app finishes the sign-in. A new passkey is asked for by itself (the effect below); its PRF secret then wraps the data key.
      if (step.status === "factor_required") {
        factorNotice = translate(
          backupCodes === null ? "auth.unlock.enrolledPasskeySignIn" : "auth.unlock.enrolledEnterNextCode",
        );
      }
      await handleAuthStep(step);
    } catch (err: any) {
      isFinishing = false;
      showInvalidCredentialsPopup(err);
      errorMsg = err?.message || translate("auth.unlock.errors.unlockFailed");
    } finally {
      isLoading = false;
    }
  }

  async function handleSetupCodesAcknowledged() {
    pendingBackupCodes = null;
    pendingRecoveryCode = null;
    showSetupCodes = false;
    await enterApp();
  }

  // Recovered after a reset (`RecoveryStep`); a freshly minted recovery code is shown once by `finishUnlock`.
  async function handleRecovered(vault: OpenedVault, via: OpenedBy) {
    if (!pendingRecovery) {
      return;
    }
    const { teacherId: id, email: userEmail, role } = pendingRecovery;
    const step: AuthStep = { id, email: userEmail, role, status: "ok", satisfied: [], available: [] };
    await finishUnlock(step, userEmail.trim().toLowerCase(), vault, via);
  }

  // A passkey is the preferred second factor: its prompt opens by itself, once per step. Cancelling leaves the chooser.
  $effect.pre(() => {
    const step = authStep;
    const loading = isLoading;
    const triedFor = passkeyAutoTriedFor;
    if (
      step &&
      step.status === "factor_required" &&
      step.available.includes("passkey") &&
      canUsePasskeys &&
      !loading &&
      triedFor !== step
    ) {
      untrack(() => {
        passkeyAutoTriedFor = step;
        void handlePasskey({ auto: true });
      });
    }
  });
</script>

<PageShell width="medium" center flush class="gap-4 py-3">
  <!-- Above the step: the cooloff can be hit from the form, the second factor and the vault prompt alike. -->
  <LockoutNotice class="mx-auto" />

  {#if $workspaceStatusStore.state === "blocked"}
    <WorkspaceBlocked reason={$workspaceStatusStore.reason} />
  {:else if isFinishing}
    <Card class="mx-auto w-full max-w-form sm:p-6">
      <SigningInStep email={finishingEmail} />
    </Card>
  {:else if checkingSession}
    <div class="flex justify-center py-6">
      <Spinner label={$t("auth.unlock.resume.checking")} class="text-2xl text-muted" />
    </div>
  {:else if resumeAccount}
    <ResumeStep account={resumeAccount} {confirmEnvelopeChange} onOpened={handleResumed} onSignOut={endResume} />
  {:else if authStep && authStep.status === "factor_required"}
    <!-- One factor is in; the password stays in memory, so this step replaces the form instead of routing. -->
    <Card class="mx-auto w-full max-w-form sm:p-6">
      {#if factorNotice}
        <Alert severity="info" class="mb-4">{factorNotice}</Alert>
      {/if}
      <FactorChooser
        available={chooserFactors}
        {passkeyPending}
        onTotp={handleSecondFactor}
        onPassword={handlePasswordFactor}
        onPasskey={() => handlePasskey()}
        onLegacyPasskey={() => handlePasskey({ legacy: true })}
        errorMsg={factorErrorMsg}
      />
    </Card>
  {:else if vaultLocked}
    <Card class="mx-auto w-full max-w-form sm:p-6">
      <VaultUnlockStep
        passkeyCanHeal={passkeyToHeal !== null}
        onPassword={handleVaultPassword}
        onRecoveryCode={handleVaultRecovery}
      />
    </Card>
  {:else if signInPaused && !adminSignIn}
    <MaintenanceSignInPaused onAdminSignIn={() => (adminSignIn = true)} />
  {:else}
    <MaintenanceSignInNotice />
    <UnlockForm
      bind:email
      bind:password
      {errorMsg}
      {infoMsg}
      {isLoading}
      onUnlock={handleUnlock}
      onPasskey={canUsePasskeys ? () => handlePasskey() : undefined}
      onLegacyPasskey={canUsePasskeys ? () => handlePasskey({ legacy: true }) : undefined}
    />
  {/if}
</PageShell>

{#if authStep && authStep.status === "enroll_required"}
  {#if enrollWithTotp}
    <TotpEnrollDialog
      onEnrolled={handleEnrolled}
      onUsePasskey={canUsePasskeys ? () => (enrollWithTotp = false) : undefined}
    />
  {:else}
    <PasskeyEnrollDialog onEnrolled={() => handleEnrolled(null)} onUseTotp={() => (enrollWithTotp = true)} />
  {/if}
{/if}

{#if pendingRecovery}
  <RecoveryStep
    teacherId={pendingRecovery.teacherId}
    {password}
    {canUsePasskeys}
    {confirmEnvelopeChange}
    onOpened={handleRecovered}
  />
{/if}

<EnvelopeChangedDialog bind:this={envelopeDialog} />

{#if showSetupCodes}
  <SetupCodesDialog
    afterSignIn
    backupCodes={pendingBackupCodes}
    recoveryCode={pendingRecoveryCode}
    onConfirm={handleSetupCodesAcknowledged}
  />
{/if}
