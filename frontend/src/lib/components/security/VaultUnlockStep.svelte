<script lang="ts">
  /** Opens the data of a signed-in account: after a sign-in whose factor yields no key (a passkey without PRF), and on the resume screen (`unlock/ResumeStep`), which adds a passkey. Password or recovery code; neither re-wraps anything. */
  import { onMount } from "svelte";
  import { faKey } from "@fortawesome/free-solid-svg-icons";
  import { Button, Field, TextInput } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { Argon2UnavailableError } from "#lib/crypto/keyDerivation";
  import {
    EnvelopeChangedError,
    EnvelopeFactorMissingError,
    PrfUnavailableError,
  } from "#lib/services/keyEnvelopeService";
  import { isCeremonyCancelled } from "#lib/webauthn/client";

  interface Props {
    onPassword: (password: string) => Promise<void>;
    onRecoveryCode: (code: string) => Promise<void>;
    /** Passkey has PRF but no usable wrap yet; opening the vault once writes one. */
    passkeyCanHeal?: boolean;
    /** A passkey that opens the data (resume); shown above the password. */
    onPasskey?: () => Promise<void>;
    /** Start `onPasskey` once on mount; a cancel leaves the form. */
    autoPasskey?: boolean;
    /** Replaces the default heading and intro. */
    title?: string;
    intro?: string;
    /** The account, for password managers (hidden username field). */
    username?: string;
  }

  let {
    onPassword,
    onRecoveryCode,
    passkeyCanHeal = false,
    onPasskey,
    autoPasskey = false,
    title,
    intro,
    username,
  }: Props = $props();

  let useRecovery = $state(false);
  let value = $state("");
  let errorMsg = $state("");
  let isWorking = $state(false);

  async function submit() {
    if (!value.trim() || isWorking) {
      return;
    }
    isWorking = true;
    errorMsg = "";
    try {
      await (useRecovery ? onRecoveryCode(value.trim()) : onPassword(value));
    } catch (err: unknown) {
      // No Argon2 in this browser: not a wrong password. Missing envelope: only a server-checked password may create the first copy.
      errorMsg =
        err instanceof Argon2UnavailableError
          ? $t("security.vaultUnlock.kdfUnavailable")
          : err instanceof EnvelopeChangedError
            ? $t("security.envelope.changedBody")
          : err instanceof EnvelopeFactorMissingError
            ? $t("security.vaultUnlock.needsPasswordSignIn")
          : useRecovery
            ? $t("security.vaultUnlock.wrongRecovery")
            : $t("security.vaultUnlock.wrongPassword");
    } finally {
      isWorking = false;
    }
  }

  function passkeyError(err: unknown): string {
    if (err instanceof EnvelopeChangedError) return $t("security.envelope.changedBody");
    if (err instanceof EnvelopeFactorMissingError || err instanceof PrfUnavailableError) {
      return $t("security.vaultUnlock.passkeyCannotOpen");
    }
    if (err instanceof Argon2UnavailableError) return $t("security.vaultUnlock.kdfUnavailable");
    return $t("security.passkey.failed");
  }

  async function usePasskey() {
    if (!onPasskey || isWorking) return;
    isWorking = true;
    errorMsg = "";
    try {
      await onPasskey();
    } catch (err: unknown) {
      if (!isCeremonyCancelled(err)) errorMsg = passkeyError(err);
    } finally {
      isWorking = false;
    }
  }

  function introText(): string {
    if (useRecovery) return $t("security.vaultUnlock.recoveryIntro");
    if (intro) return intro;
    return passkeyCanHeal ? $t("security.vaultUnlock.passwordIntroHeal") : $t("security.vaultUnlock.passwordIntro");
  }

  onMount(() => {
    if (autoPasskey) void usePasskey();
  });

  function toggle() {
    useRecovery = !useRecovery;
    value = "";
    errorMsg = "";
  }
</script>

<form class="flex w-full flex-col gap-4" onsubmit={(e) => { e.preventDefault(); submit(); }}>
  <div>
    <h2 class="m-0 text-lg font-semibold text-content">{title ?? $t("security.vaultUnlock.title")}</h2>
    <p class="mt-1 text-sm text-muted">{introText()}</p>
  </div>

  {#if username !== undefined}
    <input type="email" autocomplete="username" value={username} readonly hidden />
  {/if}

  {#if onPasskey && !useRecovery}
    <Button block icon={faKey} disabled={isWorking} onClick={usePasskey}>
      {$t("security.passkey.signIn")}
    </Button>
    <div class="flex w-full items-center gap-3 text-xs text-muted" aria-hidden="true">
      <span class="h-px min-w-0 flex-1 bg-line"></span>
      {$t("auth.unlock.cloud.or")}
      <span class="h-px min-w-0 flex-1 bg-line"></span>
    </div>
  {/if}

  <Field
    label={useRecovery
      ? $t("security.unlock.label")
      : $t("security.panel.factorPassword")}
    error={errorMsg}
  >
    {#if useRecovery}
      <TextInput
        bind:value
        placeholder={$t("security.unlock.placeholder")}
        class="font-mono"
      />
    {:else}
      <TextInput type="password" autocomplete="current-password" bind:value />
    {/if}
  </Field>

  <Button type="submit" block variant={onPasskey && !useRecovery ? "outlined" : undefined} disabled={isWorking || !value.trim()} loading={isWorking}>
    {isWorking ? $t("security.factors.checking") : $t("security.vaultUnlock.submit")}
  </Button>

  <Button variant="text" size="sm" onClick={toggle}>
    {useRecovery
      ? $t("security.vaultUnlock.usePassword")
      : $t("security.vaultUnlock.useRecovery")}
  </Button>
</form>
