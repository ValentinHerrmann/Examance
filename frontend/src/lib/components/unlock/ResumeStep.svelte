<script lang="ts">
  /** The server session is still alive (idle lock, app killed on a phone): open the data with one factor instead of a full sign-in (docs/dev/fast_reopen.md). Never runs the migration; an account without key envelopes goes back to the full sign-in. */
  import { onMount } from "svelte";
  import { Button, Card, Spinner } from "#lib/components/ui";
  import { VaultUnlockStep } from "#lib/components/security";
  import { t } from "#lib/i18n";
  import type { AuthStep } from "#lib/api/mfa";
  import { forgetPasskeyUnlock, passkeyUnlocksHere, type OpenedBy } from "#lib/auth/passkeyDevice";
  import { passkeyAssertion } from "#lib/services/secondFactor";
  import {
    EnvelopeFactorMissingError,
    PrfUnavailableError,
    openAcceptingChange,
    openWithPasskey,
    openWithPassword,
    openWithRecoveryCode,
    vaultPasskeyIds,
    type OpenedVault,
  } from "#lib/services/keyEnvelopeService";
  import { isSupported as passkeysSupported } from "#lib/webauthn/client";
  import { withinTime } from "#lib/utils/withinTime";

  interface Props {
    /** From the refresh answer; `status` is `ok`. */
    account: AuthStep;
    confirmEnvelopeChange: () => Promise<boolean>;
    onOpened: (vault: OpenedVault, via: OpenedBy) => Promise<void>;
    /** "Not you?": end the server session and show the normal sign-in; also taken when nothing here can open the data. */
    onSignOut: () => Promise<void>;
  }

  let { account, confirmEnvelopeChange, onOpened, onSignOut }: Props = $props();

  /** Null until the envelope set is read. */
  let passkeyIds = $state.raw<string[] | null>(null);
  let signingOut = $state(false);

  onMount(async () => {
    try {
      // Bounded: a stuck read falls back to password and recovery code instead of a spinner.
      const ids = await withinTime(vaultPasskeyIds(), 8_000);
      if (ids === null) {
        // No key copy yet: only a full sign-in with the server-checked password may create the first one.
        await onSignOut();
        return;
      }
      passkeyIds = passkeysSupported() ? ids : [];
    } catch {
      // Unreadable envelope list: password and recovery code still try (and report) on their own.
      passkeyIds = [];
    }
  });

  async function open(read: () => Promise<OpenedVault>, via: OpenedBy) {
    await onOpened(await openAcceptingChange(read, confirmEnvelopeChange), via);
  }

  // Pinned to the account's wrapped passkeys and never sent to `login/verify`: the session cookie is already full scope.
  async function usePasskey() {
    const { unwrap } = await passkeyAssertion({ credentialIdsB64: passkeyIds ?? [] });
    if (!unwrap) {
      forgetPasskeyUnlock();
      throw new PrfUnavailableError();
    }
    try {
      await open(() => openWithPasskey(account.id, unwrap.credentialIdB64, unwrap.prfOutput), "passkey");
    } catch (err) {
      if (err instanceof EnvelopeFactorMissingError) forgetPasskeyUnlock();
      throw err;
    }
  }

  async function signOut() {
    signingOut = true;
    try {
      await onSignOut();
    } finally {
      signingOut = false;
    }
  }
</script>

<Card class="mx-auto w-full max-w-form sm:p-6">
  {#if passkeyIds === null}
    <div class="flex justify-center py-6">
      <Spinner label={$t("auth.unlock.resume.title")} class="text-2xl text-muted" />
    </div>
  {:else}
    <VaultUnlockStep
      title={$t("auth.unlock.resume.title")}
      intro={$t("auth.unlock.resume.intro", { email: account.email })}
      username={account.email}
      onPasskey={passkeyIds.length > 0 ? usePasskey : undefined}
      autoPasskey={passkeyIds.length > 0 && passkeyUnlocksHere()}
      onPassword={(pw) =>
        open(() => openWithPassword(account.id, account.email.trim().toLowerCase(), pw, { allowMigration: false }), "password")}
      onRecoveryCode={(code) => open(() => openWithRecoveryCode(account.id, code), "recovery")}
    />
    <div class="mt-3 border-t border-line pt-3 text-center">
      <Button variant="text" size="sm" loading={signingOut} onClick={signOut}>
        {$t("auth.unlock.resume.notYou")}
      </Button>
    </div>
  {/if}
</Card>
