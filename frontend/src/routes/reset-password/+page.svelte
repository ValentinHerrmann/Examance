<script lang="ts">
  // Password reset wizard. Needs a second factor (mailbox alone must not take over an account); the data key is unwrapped in the browser with the recovery code and re-wrapped under the new password, sent in one request.
  import { onMount } from "svelte";
  import { api, apiErrorMessage } from "#lib/api/client";
  import { takeUrlToken } from "#lib/utils/urlToken";
  import { t, translate } from "#lib/i18n";
  import { startReset, submitBackupCode, submitTotp, type AuthStep } from "#lib/api/mfa";
  import { isSupported as passkeysSupported } from "#lib/webauthn/client";
  import { codeFactorError, signInWithPasskey, type PasskeyUnwrap } from "#lib/services/secondFactor";
  import { envelopeSetToDto } from "#lib/api/keyEnvelopes";
  import { prewarmArgon2 } from "#lib/crypto/keyDerivation";
  import {
    buildResetEnvelopeSet,
    EnvelopeChangedError,
    openAcceptingChange,
    openWithPasskey,
    openWithRecoveryCode,
    pinEnvelopeSet,
  } from "#lib/services/keyEnvelopeService";
  import { EnvelopeChangedDialog, FactorChooser, SetupCodesDialog } from "#lib/components/security";
  import { Alert, Button, Field, TextInput } from "#lib/components/ui";
  import AuthCard from "#lib/components/unlock/AuthCard.svelte";

  type Stage = "password" | "factor" | "key";

  let token = $state("");
  let newPassword = $state("");
  let confirmPassword = $state("");
  let isSubmitting = $state(false);
  let errorMsg = $state("");
  let successMsg = $state("");
  let envelopeDialog: EnvelopeChangedDialog;

  let stage: Stage = $state("password");
  let step = $state.raw<AuthStep | null>(null);
  let factorErrorMsg = $state("");
  let recoveryCode = $state("");
  let recoveryErrorMsg = $state("");
  let skipConfirmed = $state(false);
  /** A freshly minted recovery code, shown once after a successful reset. */
  let issuedRecoveryCode: string | null = $state(null);
  const canUsePasskeys = passkeysSupported();

  /** What the server offers as second factor, minus password and passkey where WebAuthn is unsupported. */
  let availableFactors = $derived(
    (step?.available ?? ["totp"]).filter((f) => f !== "password" && (f !== "passkey" || canUsePasskeys)),
  );
  /** False for a fresh account (no key copy, nothing authored): there is no data to recover, so the recovery-code step (and its "your data stays sealed" warning) is skipped. */
  let needsKeyRecovery = $state(true);
  /** A passkey that carried the second factor and yielded its PRF secret; it already recovered the data key, so the recovery-code step is skipped. */
  let passkeyUnwrap = $state.raw<PasskeyUnwrap | null>(null);

  onMount(() => {
    token = takeUrlToken();
    if (!token) {
      errorMsg = translate("auth.resetPassword.errors.tokenMissingOnLoad");
    }
    // The reset re-wraps under the new password and a new recovery code: both Argon2 runs skip the WASM load.
    return prewarmArgon2();
  });

  function validatePassword(): boolean {
    if (!token) {
      errorMsg = translate("auth.resetPassword.errors.tokenMissing");
      return false;
    }
    if (!newPassword) {
      errorMsg = translate("auth.resetPassword.errors.enterNewPassword");
      return false;
    }
    if (newPassword.length < 12) {
      errorMsg = translate("auth.resetPassword.errors.passwordTooShort");
      return false;
    }
    if (newPassword !== confirmPassword) {
      errorMsg = translate("auth.resetPassword.errors.passwordsDoNotMatch");
      return false;
    }
    return true;
  }

  /** Step one: choose the new password and open the reset with the emailed token. */
  async function handleResetPassword() {
    errorMsg = "";
    successMsg = "";
    if (!validatePassword()) {
      return;
    }

    isSubmitting = true;
    try {
      step = await startReset(token);
      needsKeyRecovery = step.needs_key_recovery !== false;
      // An account that never finished enrolling has no second factor to offer; requiring one would strand it. It goes straight to key recovery.
      if (step.status === "factor_required") {
        stage = "factor";
      } else {
        await enterKeyStage();
      }
    } catch (err: unknown) {
      errorMsg = apiErrorMessage(err, translate("auth.resetPassword.errors.failed"));
    } finally {
      isSubmitting = false;
    }
  }

  /** Step two: the second factor. */
  async function handleSecondFactor(code: string, useBackupCode: boolean) {
    factorErrorMsg = "";
    try {
      step = useBackupCode ? await submitBackupCode(code) : await submitTotp(code);
      if (step.status === "ok") {
        await enterKeyStage();
      }
    } catch (err: unknown) {
      factorErrorMsg = codeFactorError(err);
    }
  }

  /** Second factor by passkey, which may also recover the key outright. */
  async function handlePasskeyFactor() {
    factorErrorMsg = "";
    try {
      const result = await signInWithPasskey();
      step = result.step;
      if (result.unwrap) passkeyUnwrap = result.unwrap;
      if (step.status === "ok") {
        if (passkeyUnwrap) {
          // The passkey already holds a copy of the data key. Nothing else to ask for.
          stage = "key";
          await finishReset(true);
        } else {
          await enterKeyStage();
        }
      }
    } catch {
      factorErrorMsg = translate("security.passkey.failed");
    }
  }

  /** After the factors: the recovery-code step, or straight to finishing when there is nothing to recover. */
  async function enterKeyStage() {
    if (needsKeyRecovery) {
      stage = "key";
      return;
    }
    await finishReset(false);
    if (recoveryErrorMsg) {
      // The key step is not on screen; report on the password step instead.
      errorMsg = recoveryErrorMsg;
      recoveryErrorMsg = "";
      stage = "password";
    }
  }

  class PasskeyKeyMissing extends Error {}

  /** Opens the data key with the passkey's copy, else the recovery code. A passkey without a usable copy drops back to the recovery-code field instead of only retrying the same passkey (#472); a changed envelope set is the substitution alarm and stays as it is. */
  async function openVault(teacherId: string, unwrap: typeof passkeyUnwrap) {
    try {
      return await openAcceptingChange(
        () =>
          unwrap
            ? openWithPasskey(teacherId, unwrap.credentialIdB64, unwrap.prfOutput)
            : openWithRecoveryCode(teacherId, recoveryCode),
        () => envelopeDialog.open(),
      );
    } catch (openErr) {
      if (!unwrap || openErr instanceof EnvelopeChangedError) throw openErr;
      passkeyUnwrap = null;
      throw new PasskeyKeyMissing();
    }
  }

  /** Step three: recover the data key and finish. The re-wrapped key goes with the new password in one request; skipping it leaves old data sealed. */
  async function finishReset(withRecovery: boolean) {
    recoveryErrorMsg = "";
    if (!step) {
      return;
    }
    isSubmitting = true;
    try {
      let envelopeDto: Record<string, unknown> | undefined;
      let mintedCode: string | null = null;
      let builtSet: Awaited<ReturnType<typeof buildResetEnvelopeSet>> | null = null;

      if (withRecovery) {
        const vault = await openVault(step.id, passkeyUnwrap);
        builtSet = await buildResetEnvelopeSet(step.id, vault, newPassword);
        envelopeDto = envelopeSetToDto(builtSet.set);
        mintedCode = builtSet.recoveryCode;
      }

      const res = await api.post<{ message: string }>(
        "/auth/reset-password",
        { token, new_password: newPassword, envelope: envelopeDto ?? null },
        { silentError: true },
      );

      if (builtSet) {
        // The set was written by the reset request rather than by saveEnvelopes, so pin it here: this browser built it and knows it is genuine.
        await pinEnvelopeSet(step.id, builtSet.set);
      }

      successMsg = res.message || translate("auth.resetPassword.defaultSuccess");
      newPassword = "";
      confirmPassword = "";
      recoveryCode = "";
      issuedRecoveryCode = mintedCode;
    } catch (err: unknown) {
      if (err instanceof PasskeyKeyMissing) recoveryErrorMsg = translate("security.reset.passkeyNoKey");
      else
        recoveryErrorMsg =
          err instanceof EnvelopeChangedError
            ? translate("security.envelope.changedBody")
            : apiErrorMessage(err, translate("auth.resetPassword.errors.failed"));
    } finally {
      isSubmitting = false;
    }
  }
</script>

<AuthCard title={$t("auth.resetPassword.title")} subtitle={$t("auth.resetPassword.subtitle")}>

  {#if successMsg}
    <Alert severity="success" class="mb-5">{successMsg}</Alert>
    <div class="mb-6 text-center">
      <Button href="/unlock">{$t("auth.resetPassword.proceedToSignIn")}</Button>
    </div>
  {:else if stage === "factor"}
    <h2 class="m-0 text-lg font-semibold text-content">{$t("security.reset.step2Title")}</h2>
    <p class="mt-1 mb-4 text-sm text-muted">{$t("security.reset.step2Intro")}</p>
    <!-- The same chooser the sign-in screen uses, minus the password: a reset exists because the password is unavailable, and the emailed token already stands in for it. -->
    <FactorChooser
      available={availableFactors}
      onTotp={handleSecondFactor}
      onPassword={async () => {}}
      onPasskey={handlePasskeyFactor}
      bind:errorMsg={factorErrorMsg}
    />
  {:else if stage === "key"}
    <h2 class="m-0 text-lg font-semibold text-content">{$t("security.reset.keyTitle")}</h2>
    {#if passkeyUnwrap}
      <p class="mt-1 mb-4 text-sm text-muted">{$t("security.reset.passkeyRecovered")}</p>
    {:else}
      <p class="mt-1 mb-4 text-sm text-muted">{$t("security.reset.keyIntro")}</p>
    {/if}

    <form class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); finishReset(true); }}>
      {#if !passkeyUnwrap}
        <Field label={$t("security.unlock.label")} error={recoveryErrorMsg}>
          <TextInput
            bind:value={recoveryCode}
            placeholder={$t("security.unlock.placeholder")}
            class="font-mono tracking-wider"
          />
      </Field>
      {:else if recoveryErrorMsg}
        <p class="m-0 text-sm text-danger-fg" role="alert">{recoveryErrorMsg}</p>
      {/if}

      <Button
        type="submit"
        block
        disabled={isSubmitting || (!passkeyUnwrap && !recoveryCode.trim())}
        loading={isSubmitting}
      >
        {isSubmitting ? $t("security.reset.working") : $t("security.unlock.submit")}
      </Button>
    </form>

    <div class="mt-4 flex flex-col gap-2">
      {#if skipConfirmed}
        <p class="m-0 text-sm text-content" role="alert">
          {$t("security.reset.keySkipWarning")}
        </p>
        <Button variant="solid" severity="danger" disabled={isSubmitting} onClick={() => finishReset(false)}>
          {$t("security.reset.keySkipConfirm")}
        </Button>
      {:else}
        <Button variant="text" size="sm" class="self-start" onClick={() => (skipConfirmed = true)}>
          {$t("security.reset.keySkip")}
        </Button>
      {/if}
    </div>
  {:else}
    {#if errorMsg}
      <Alert severity="danger" class="mb-5">{errorMsg}</Alert>
    {/if}

    <form onsubmit={(e) => { e.preventDefault(); handleResetPassword(); }} class="flex flex-col gap-5">
      <Field forId="newPassword" label={$t("auth.resetPassword.newPasswordLabel")}>
        {#snippet children({ id })}
          <TextInput
            {id}
            type="password"
            bind:value={newPassword}
            placeholder={$t("auth.resetPassword.newPasswordPlaceholder")}
            autocomplete="new-password"
            minlength={12}
            required
            disabled={isSubmitting || !token}
          />
        {/snippet}
      </Field>

      <Field forId="confirmPassword" label={$t("auth.resetPassword.confirmPasswordLabel")}>
        {#snippet children({ id })}
          <TextInput
            {id}
            type="password"
            bind:value={confirmPassword}
            placeholder={$t("auth.resetPassword.confirmPasswordPlaceholder")}
            autocomplete="new-password"
            minlength={12}
            required
            disabled={isSubmitting || !token}
          />
        {/snippet}
      </Field>

      <Button type="submit" block disabled={isSubmitting || !token}>
        {isSubmitting ? $t("auth.resetPassword.setting") : $t("auth.resetPassword.setPassword")}
      </Button>
    </form>
  {/if}

  <div class="mt-6 text-center">
    <a href="/unlock" class="text-sm text-accent no-underline hover:underline">{$t("auth.resetPassword.backToUnlock")}</a>
  </div>
</AuthCard>

<EnvelopeChangedDialog bind:this={envelopeDialog} />

{#if issuedRecoveryCode}
  <!-- The code that got us here is spent; this replacement is shown once. -->
  <SetupCodesDialog recoveryCode={issuedRecoveryCode} onConfirm={() => (issuedRecoveryCode = null)} />
{/if}
