import { goto } from "$app/navigation";
import { translate } from "#lib/i18n";
import { isUnlocked, sessionStore } from "#lib/stores/session";
import { ApiError, api, refreshSession } from "#lib/api/client";
import { prewarmArgon2 } from "#lib/crypto/keyDerivation";
import { get } from "svelte/store";
import { submitBackupCode, submitPassword, submitPasswordFactor, submitTotp, type AuthStep } from "#lib/api/mfa";
import { isCeremonyCancelled, isSupported as passkeysSupported } from "#lib/webauthn/client";
import { loginOptions, type CeremonyOptions } from "#lib/api/webauthn";
import { forgetPasskeyUnlock, noteOpenedBy, passkeyUnlocksHere, type OpenedBy } from "#lib/auth/passkeyDevice";
import { startPasskeyAutofill, stopPasskeyAutofill } from "#lib/auth/passkeyAutofill";
import { timed } from "#lib/auth/unlockTrace";
import { withinTime } from "#lib/utils/withinTime";
import { prefetchCapabilities } from "#lib/stores/capabilities";
import { rememberOldPasskeySignIn } from "#lib/domainMove";
import { codeFactorError, signInWithPasskey, verifyPasskeyAssertion, type PasskeyAssertion, type PasskeyUnwrap } from "#lib/services/secondFactor";
import { addPasskeyWrap, EnvelopeChangedError, EnvelopeFactorMissingError, materializeSession, openAcceptingChange, openWithPasskey, openWithPassword, openWithRecoveryCode, type OpenedVault } from "#lib/services/keyEnvelopeService";
import { openWorkspace } from "#lib/db/workspace";
import { runPseudonymRekey } from "#lib/services/pseudonymRekey";
import { workspaceStatusStore } from "#lib/stores/workspaceState";
import { ADMIN_HOME } from "#lib/stores/navigationStore";
import { passkeyFailureText, showInvalidCredentialsPopup, vaultFailureMessage } from "#lib/auth/signInErrors";

/** Past this the form shows: a slow or stuck check must never leave the page on a spinner. */
const RESUME_CHECK_MS = 8_000;

/** What the page tells the flow: whether sign-in is paused for maintenance, and the one-time question for a changed key copy (issue #180). */
export interface SignInFlowOptions {
  signInPaused: () => boolean;
  confirmEnvelopeChange: () => Promise<boolean>;
}

/** The unlock page's sign-in flow (password, passkey, second factor, vault, resume, recovery): its state and steps; the page renders them. */
export class SignInFlow {
  constructor(private readonly opts: SignInFlowOptions) {}
  password = $state("");
  email = $state("");
  errorMsg = $state("");
  infoMsg = $state("");
  /** Shown above the factor chooser after the authenticator was just enrolled. */
  factorNotice = $state("");
  isLoading = $state(false);
  adminSignIn = $state(false);
  /** Set when a login minted a new recovery code that must be shown once. */
  pendingRecoveryCode: string | null = $state(null);
  /** Set when the password wrap is unusable (as after a password reset); holds what the recovery dialog needs. */
  pendingRecovery: { teacherId: string; email: string; role: "teacher" | "admin" } | null =
    $state.raw(null);
  // The sign-in in progress (two of three factors). `password` stays in memory until it finishes, since it unwraps the data key once the session is real; it is never persisted or sent anywhere else.
  authStep = $state.raw<AuthStep | null>(null);
  factorErrorMsg = $state("");
  /** Backup codes from a just-completed enrollment, shown once. */
  pendingBackupCodes: string[] | null = $state.raw(null);
  /** Whether to show the codes: minted steps earlier, they must not appear while the sign-in is finishing. */
  showSetupCodes = $state(false);
  /** Signed in with nothing that opens the vault (e.g. passkey without PRF plus authenticator). */
  vaultLocked: AuthStep | null = $state.raw(null);
  // Both factors are in and the vault is opening. Rendered ahead of everything else; otherwise the login form showed for as long as Argon2id took, which read as a failed sign-in.
  isFinishing = $state(false);
  /** The account being signed in, for the panel that says so. */
  finishingEmail = $state("");
  readonly canUsePasskeys = passkeysSupported();
  /** PRF secret from a passkey assertion, held until the vault opens (lets passkey + TOTP skip the password). */
  passkeyUnwrap: PasskeyUnwrap | null = null;
  // True only once the server accepted `password` in this sign-in. Unsubmitted text would otherwise be used to open the vault and, on an account without an envelope, seal a wrong data key over every record.
  passwordVerified = false;
  /** The step whose passkey prompt already auto-started: one attempt per step, a cancel must not re-prompt. */
  passkeyAutoTriedFor: AuthStep | null = $state.raw(null);
  passkeyPending = $state(false);
  /** A PRF passkey that signed in but has no working wrap; re-wrapped once the vault opens another way. */
  passkeyToHeal: PasskeyUnwrap | null = $state.raw(null);
  /** Which second factor the enrollment step sets up; a passkey is offered first where the browser can make one (issue #72). */
  enrollWithTotp = $state(!this.canUsePasskeys);
  /** True until the mount check knows whether a live server session can be resumed. */
  checkingSession = $state(true);
  /** A live full-scope session whose data is locked: one factor opens it (docs/dev/fast_reopen.md). */
  resumeAccount = $state.raw<AuthStep | null>(null);
  /** Set on teardown, so a sign-in that settles after navigation starts no new passkey request. */
  left = false;

  // A live session resumes; otherwise a device that opened with a passkey before asks for it at once (options fetched alongside the check), and the e-mail field offers passkeys.
  checkSession = async () => {
    const options = this.canUsePasskeys && passkeyUnlocksHere() ? loginOptions().catch(() => undefined) : undefined;
    if (!get(isUnlocked)) {
      try {
        const answer = await timed("resume check", () => withinTime(refreshSession(), RESUME_CHECK_MS));
        if (answer?.status === "ok") {
          this.resumeAccount = { id: answer.id, email: answer.email, role: answer.role, status: "ok", satisfied: [], available: [] };
        }
      } catch {
        // No live session (401) or offline: the normal sign-in.
      }
    }
    this.checkingSession = false;
    if (this.resumeAccount || !this.canUsePasskeys || (this.opts.signInPaused() && !this.adminSignIn)) return;
    if (options) await this.handlePasskey({ auto: true, options: await options });
    else this.offerPasskeyAutofill();
  };

  /** Passkeys in the e-mail field's autofill, while the form is the thing on screen. */
  offerPasskeyAutofill = () => {
    const formShown = !this.authStep && !this.isFinishing && !this.vaultLocked && !this.resumeAccount && !this.checkingSession && !this.pendingRecovery && !this.showSetupCodes;
    if (this.canUsePasskeys && !this.left && formShown && get(workspaceStatusStore).state !== "blocked") {
      void startPasskeyAutofill((result) => void this.handlePasskey({ assertion: result }));
    }
  };

  handleResumed = async (vault: OpenedVault, via: OpenedBy) => {
    const step = this.resumeAccount;
    if (!step) return;
    if (step.role === "teacher") prefetchCapabilities();
    this.isFinishing = true;
    this.finishingEmail = step.email;
    this.resumeAccount = null;
    try {
      await this.finishUnlock(step, step.email.trim().toLowerCase(), vault, via);
    } catch (err) {
      this.isFinishing = false;
      this.resumeAccount = step;
      throw err;
    }
  };

  // "Not you?": the session ends on the server too, so the full sign-in starts clean.
  endResume = async () => {
    await api.post("/auth/logout", undefined, { silentError: true }).catch(() => {});
    this.resumeAccount = null;
    this.offerPasskeyAutofill();
  };


  handleUnlock = async () => {
    this.errorMsg = "";
    this.infoMsg = "";
    this.factorNotice = "";
    const normalizedEmail = this.email.trim().toLowerCase();
    if (!normalizedEmail) {
      this.errorMsg = translate("auth.unlock.errors.enterEmail");
      return;
    }
    if (!this.password) {
      this.errorMsg = translate("auth.unlock.errors.enterPassword");
      return;
    }

    this.isLoading = true;
    this.passwordVerified = false;
    this.passkeyUnwrap = null;
    this.passkeyToHeal = null;
    rememberOldPasskeySignIn(false);
    stopPasskeyAutofill();
    try {
      // Starting a sign-in demotes the access cookie and clears the refresh cookie, so client state must follow, or an unlocked tab keeps rendering and every request 403s (seen on back-navigation).
      sessionStore.lock();

      // First factor. A correct password no longer produces a session: the server answers with what is still outstanding.
      const step = await submitPassword(normalizedEmail, this.password);
      this.passwordVerified = true;

      await this.handleAuthStep(step);
    } catch (err: any) {
      showInvalidCredentialsPopup(err);
      if (err instanceof ApiError && err.code === 'ERR_ACCOUNT_LOCKED') {
        this.errorMsg = translate("errors.code.ERR_ACCOUNT_LOCKED");
      } else if (err instanceof EnvelopeChangedError) {
        this.errorMsg = translate("security.envelope.changedBody");
      } else if (err instanceof EnvelopeFactorMissingError) {
        this.errorMsg = translate("security.envelope.missingPassword");
      } else {
        // "Failed to fetch" is the browser's opaque network error: the server could not be reached.
        const raw: string = err.message || '';
        this.errorMsg =
          raw === 'Failed to fetch'
            ? translate("auth.unlock.errors.couldNotReachServer")
            : raw || translate("auth.unlock.errors.unlockFailed");
      }
    } finally {
      this.isLoading = false;
      this.offerPasskeyAutofill();
    }
  };

  /** Act on the server's answer: enrolment needed, another factor outstanding, or vault can be opened. */
  handleAuthStep = async (step: AuthStep) => {
    this.factorErrorMsg = "";

    if (step.status === "approval_pending") {
      // The password was right, but no admin has approved this self-registered account yet. The server issued no token; there is nothing to continue.
      this.authStep = null;
      this.password = "";
      this.passwordVerified = false;
      this.infoMsg = translate("auth.unlock.approvalPending");
      return;
    }

    if (step.status !== "ok") {
      // Enrollment and the second factor are both rendered from `authStep`. The loading step must give way to them: the template checks `isFinishing` first, so leaving it set hid the step for good (seen right after enrolling the authenticator, when the replayed password now needs a second factor).
      this.authStep = step;
      this.isFinishing = false;
      return;
    }

    // Asked alongside the envelopes and the KDF; `decide()` takes the answer once the session is this account's.
    if (step.role === "teacher") prefetchCapabilities();
    // Deliberately not stored: there is nothing to render from an "ok" step, and keeping the previous `factor_required` one is what lets the chooser come back — with its error visible — if opening the vault fails.
    this.isFinishing = true;
    this.finishingEmail = step.email;
    try {
      await this.openVault(step);
    } catch (err) {
      this.isFinishing = false;
      throw err;
    }
  };

  // Recover the data key and start the session. On a pre-envelope account this runs the one-time migration, adopting the old derived key as the data key so nothing is re-encrypted.
  openVault = async (step: AuthStep) => {
    const normalizedEmail = step.email.trim().toLowerCase();
    let vault;

    if (this.passkeyUnwrap) {
      // Signed in without the password. The passkey's PRF secret opens the vault instead, which is the whole reason that secret is asked for during the ceremony.
      const unwrap = this.passkeyUnwrap;
      this.passkeyUnwrap = null;
      try {
        vault = await openAcceptingChange(
          () => openWithPasskey(step.id, unwrap.credentialIdB64, unwrap.prfOutput),
          this.opts.confirmEnvelopeChange,
        );
      } catch (passkeyErr) {
        // A PRF passkey with no usable wrap (never wrapped, or sealed under another passkey's secret): fall back to a server-checked password, else ask, and re-wrap once open. A changed envelope set is the substitution alarm and must surface.
        if (passkeyErr instanceof EnvelopeChangedError) {
          throw passkeyErr;
        }
        console.warn("[Crypto Warning] Passkey could not open the vault:", passkeyErr);
        forgetPasskeyUnlock();
        this.passkeyToHeal = unwrap;
        vault = null;
      }
      if (vault) {
        await this.finishUnlock(step, normalizedEmail, vault, "passkey");
        return;
      }
    }

    if (!this.password || !this.passwordVerified) {
      // Nothing here can open the vault (no PRF secret, no password), so ask; unwrapping with an empty string used to surface as a bogus "code not valid".
      this.vaultLocked = step;
      this.authStep = null;
      this.isFinishing = false;
      return;
    }

    try {
      // Server-verified, so the one-time migration may run on it.
      vault = await openAcceptingChange(
        () => openWithPassword(step.id, normalizedEmail, this.password, { allowMigration: true }),
        this.opts.confirmEnvelopeChange,
      );
    } catch (envelopeErr) {
      if (envelopeErr instanceof EnvelopeFactorMissingError) {
        // The password is correct — the server accepted it — but it no longer opens the stored key. That is what a reset leaves behind, and the recovery code is the way out of it.
        this.pendingRecovery = { teacherId: step.id, email: step.email, role: step.role };
        this.authStep = null;
        this.isFinishing = false;
        return;
      }
      throw envelopeErr;
    }

    await this.finishUnlock(step, normalizedEmail, vault, "password");
  };

  // Leave for an authenticated session. The session must own this browser's workspace and the account's storage mode is loaded (lib/db/workspace.ts); a blocked workspace stays on this page with an explanation, an unchosen mode is asked for by the root layout.
  enterApp = async () => {
    // The session is open: nothing needs the password any more (the PRF secret is dropped once used).
    this.password = "";
    // A workspace this account does not own stays on this page with an explanation (see template).
    const status = await timed("workspace", () => openWorkspace());
    if (status.state === "blocked") {
      this.isFinishing = false;
      return;
    }
    // Before any route reads results (issue #177); a failure leaves them at version 1, which keeps working.
    if (status.state === "ok") await runPseudonymRekey();
    await timed("goto", () => goto(status.state === "admin" ? ADMIN_HOME : "/"));
  };

  /** Start the session from an opened vault and leave the sign-in screen. */
  finishUnlock = async (
    step: AuthStep,
    normalizedEmail: string,
    vault: OpenedVault,
    via: OpenedBy,
  ) => {
    noteOpenedBy(via);
    if (this.passkeyToHeal) {
      // The vault was opened by a route that proves the data key (an existing envelope unwrapped, or a server-checked password), so wrapping it for this passkey is safe. Best effort: the sign-in must not fail over it.
      const heal = this.passkeyToHeal;
      this.passkeyToHeal = null;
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

    this.authStep = null;
    this.pendingRecovery = null;

    if (vault.newRecoveryCode) {
      this.pendingRecoveryCode = vault.newRecoveryCode;
    }

    if (this.pendingRecoveryCode || this.pendingBackupCodes) {
      // Shown once, and the dashboard waits until they are acknowledged: these are the only copies of the two factors that always work.
      this.showSetupCodes = true;
      this.isFinishing = false;
      return;
    }

    await this.enterApp();
  };

  // Sign in with a passkey, in either factor position. With PRF the assertion also yields the secret that opens the vault, so passkey + authenticator never needs the password.
  handlePasskey = async (
    opts: { auto?: boolean; legacy?: boolean; options?: CeremonyOptions; assertion?: PasskeyAssertion } = {},
  ) => {
    // A modal prompt needs the autofill request out of the way; an autofill answer has already ended it.
    if (!opts.assertion) stopPasskeyAutofill();
    // Which error slot to write to. Mid-sign-in the form is not on screen, so a failure reported there would be invisible.
    const inProgress = this.authStep !== null;
    this.errorMsg = "";
    this.infoMsg = "";
    this.factorErrorMsg = "";
    this.isLoading = true;
    this.passkeyPending = inProgress;
    try {
      if (!inProgress) {
        // A passkey-first sign-in never submitted the password field, so its contents are unverified and must not open (or migrate) the vault.
        this.passwordVerified = false;
        this.passkeyUnwrap = null;
        this.passkeyToHeal = null;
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
      if (unwrap) this.passkeyUnwrap = unwrap;
      await this.handleAuthStep(step);
    } catch (err: unknown) {
      if (opts.auto && isCeremonyCancelled(err)) {
        // The automatic prompt was declined: the chooser below is the answer, not an error.
        return;
      }
      const text = passkeyFailureText(err, opts.legacy === true);
      if (inProgress) {
        this.factorErrorMsg = text;
      } else {
        this.errorMsg = text;
      }
    } finally {
      this.isLoading = false;
      this.passkeyPending = false;
      if (!inProgress) this.offerPasskeyAutofill();
    }
  };



  /** The password as the second factor, kept in `password` because `openVault` needs it to unwrap. */
  handlePasswordFactor = async (entered: string) => {
    this.factorErrorMsg = "";
    try {
      const step = await submitPasswordFactor(entered);
      this.password = entered;
      this.passwordVerified = true;
      await this.handleAuthStep(step);
    } catch (err: any) {
      showInvalidCredentialsPopup(err);
      const code = err instanceof ApiError ? err.code : "";
      this.factorErrorMsg =
        vaultFailureMessage(err) ??
        (code === "ERR_ACCOUNT_LOCKED"
          ? translate("errors.code.ERR_ACCOUNT_LOCKED")
          : code === "ERR_STEP_EXPIRED"
            ? translate("security.factors.expired")
            : translate("security.factors.wrongPassword"));
    }
  };

  /** Unwrap the vault after a sign-in that produced no key material. */
  handleVaultPassword = async (entered: string) => {
    if (!this.vaultLocked) {
      return;
    }
    const step = this.vaultLocked;
    const normalizedEmail = step.email.trim().toLowerCase();
    // Not checked by the server, so never allowed to run the migration: an account without an envelope must sign in with its password once first.
    const vault = await openAcceptingChange(
      () => openWithPassword(step.id, normalizedEmail, entered, { allowMigration: false }),
      this.opts.confirmEnvelopeChange,
    );
    this.password = entered;
    // Busy panel before the step is cleared, or the last stretch falls through to the login form again.
    this.isFinishing = true;
    this.finishingEmail = step.email;
    this.vaultLocked = null;
    await this.finishUnlock(step, normalizedEmail, vault, "password");
  };

  // Unwrap with the recovery code. Deliberately no re-wrap (unlike `handleRecovery`): the wraps are fine and no password was typed, so rewrapping would seal the account under an empty string.
  handleVaultRecovery = async (recoveryCode: string) => {
    if (!this.vaultLocked) {
      return;
    }
    const step = this.vaultLocked;
    const normalizedEmail = step.email.trim().toLowerCase();
    const vault = await openAcceptingChange(
      () => openWithRecoveryCode(step.id, recoveryCode),
      this.opts.confirmEnvelopeChange,
    );
    this.isFinishing = true;
    this.finishingEmail = step.email;
    this.vaultLocked = null;
    await this.finishUnlock(step, normalizedEmail, vault, "recovery");
  };

  /** Second factor: an authenticator code, or a backup code standing in for one. */
  handleSecondFactor = async (code: string, useBackupCode: boolean) => {
    this.factorErrorMsg = "";
    try {
      await this.handleAuthStep(useBackupCode ? await submitBackupCode(code) : await submitTotp(code));
    } catch (err: any) {
      this.factorErrorMsg = vaultFailureMessage(err) ?? codeFactorError(err);
    }
  };

  // Enrollment finished: replay the still-held password to turn the enrollment token into a real session and store the key for the first time.
  handleEnrolled = async (backupCodes: string[] | null) => {
    // Held, not shown. The recovery code does not exist yet — it is minted when the key envelope is created a few steps from here — and showing the two sets in sequence is what made the second look like a repeat of the first.
    this.pendingBackupCodes = backupCodes;
    this.authStep = null;
    // Past the credentials already: the replay must not fall through to the login form either.
    this.isFinishing = true;
    this.finishingEmail = this.email.trim().toLowerCase();
    this.isLoading = true;
    try {
      const step = await submitPassword(this.email.trim().toLowerCase(), this.password);
      this.passwordVerified = true;
      // With the authenticator confirmed the account has two factors, so the password alone now asks for the second one. The confirmation code is spent; the next code from the app finishes the sign-in. A new passkey is asked for by itself (the effect below); its PRF secret then wraps the data key.
      if (step.status === "factor_required") {
        this.factorNotice = translate(
          backupCodes === null ? "auth.unlock.enrolledPasskeySignIn" : "auth.unlock.enrolledEnterNextCode",
        );
      }
      await this.handleAuthStep(step);
    } catch (err: any) {
      this.isFinishing = false;
      showInvalidCredentialsPopup(err);
      this.errorMsg = err?.message || translate("auth.unlock.errors.unlockFailed");
    } finally {
      this.isLoading = false;
    }
  };

  handleSetupCodesAcknowledged = async () => {
    this.pendingBackupCodes = null;
    this.pendingRecoveryCode = null;
    this.showSetupCodes = false;
    await this.enterApp();
  };

  // Recovered after a reset (`RecoveryStep`); a freshly minted recovery code is shown once by `finishUnlock`.
  handleRecovered = async (vault: OpenedVault, via: OpenedBy) => {
    if (!this.pendingRecovery) {
      return;
    }
    const { teacherId: id, email: userEmail, role } = this.pendingRecovery;
    const step: AuthStep = { id, email: userEmail, role, status: "ok", satisfied: [], available: [] };
    await this.finishUnlock(step, userEmail.trim().toLowerCase(), vault, via);
  };

  /** Starts the resume check and the Argon2 prewarm; returns the cleanup for the page's `onMount`. */
  mount = () => {
    // The password path's Argon2 then starts without loading its WASM.
    const releaseArgon2 = prewarmArgon2();
    void this.checkSession();
    return () => {
      this.left = true;
      stopPasskeyAutofill();
      releaseArgon2();
    };
  };
}
