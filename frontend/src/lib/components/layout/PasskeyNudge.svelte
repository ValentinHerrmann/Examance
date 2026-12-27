<script lang="ts">
  /** Suggests a passkey after a password or recovery-code sign-in, only on a device with a built-in authenticator (phone, Windows Hello, Touch ID): elsewhere a passkey means a USB key or a phone QR code, slower than password plus resume (docs/dev/fast_reopen.md). */
  import { untrack } from "svelte";
  import { faKey } from "@fortawesome/free-solid-svg-icons";
  import { Alert, Button } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { dismissPasskeyNudge, openedBy, passkeyNudgeDismissed } from "#lib/auth/passkeyDevice";
  import FactorConfirmDialog from "#lib/components/security/FactorConfirmDialog.svelte";
  import { addPasskey } from "#lib/services/passkeyRegistration";
  import { ConfirmationCancelledError, passkeyWrapIds } from "#lib/services/keyEnvelopeService";
  import { isUnlocked, sessionStore } from "#lib/stores/session";
  import { workspaceStatusStore } from "#lib/stores/workspaceState";
  import { hasPlatformAuthenticator } from "#lib/webauthn/client";

  let show = $state(false);
  let adding = $state(false);
  let confirmDialog: FactorConfirmDialog;
  let outcome = $state<"added" | "failed" | null>(null);
  /** The session this check ran for; a new sign-in checks again. */
  let checkedFor: string | null = null;

  // Teacher sessions only (`ok` is never an admin's state), opened without a passkey, with no passkey that opens the data yet.
  async function check(teacherId: string) {
    const via = openedBy();
    if (passkeyNudgeDismissed() || (via !== "password" && via !== "recovery")) return;
    if (!(await hasPlatformAuthenticator())) return;
    try {
      show = (await passkeyWrapIds()).length === 0 && $sessionStore.teacherId === teacherId;
    } catch {
      show = false;
    }
  }

  async function add() {
    const teacherId = $sessionStore.teacherId;
    if (adding || !teacherId) return;
    adding = true;
    try {
      const { wrap } = await addPasskey(teacherId, null, confirmDialog.confirm);
      outcome = wrap === "opensData" ? "added" : "failed";
      if (wrap === "opensData") dismissPasskeyNudge();
    } catch (err) {
      if (!(err instanceof ConfirmationCancelledError)) outcome = "failed";
    } finally {
      adding = false;
    }
  }

  function later() {
    dismissPasskeyNudge();
    show = false;
  }

  $effect.pre(() => {
    const unlocked = $isUnlocked;
    const ready = $workspaceStatusStore.state === "ok";
    const teacherId = $sessionStore.teacherId;
    untrack(() => {
      if (!unlocked || !ready || !teacherId) {
        show = false;
        outcome = null;
        checkedFor = null;
        return;
      }
      if (checkedFor === teacherId) return;
      checkedFor = teacherId;
      void check(teacherId);
    });
  });
</script>

{#if show}
  {#if outcome === "added"}
    <Alert severity="success" class="mx-3 mt-2 sm:mx-4" onDismiss={() => (show = false)}>
      {$t("auth.unlock.passkeyNudge.added")}
    </Alert>
  {:else}
    <Alert severity="info" title={$t("auth.unlock.passkeyNudge.title")} class="mx-3 mt-2 sm:mx-4" onDismiss={later}>
      {outcome === "failed" ? $t("auth.unlock.passkeyNudge.failed") : $t("auth.unlock.passkeyNudge.body")}
      {#snippet actions()}
        <Button icon={faKey} loading={adding} onClick={add}>{$t("auth.unlock.passkeyNudge.add")}</Button>
        <Button variant="outlined" severity="secondary" disabled={adding} onClick={later}>
          {$t("auth.unlock.passkeyNudge.later")}
        </Button>
      {/snippet}
    </Alert>
  {/if}
{/if}

<FactorConfirmDialog bind:this={confirmDialog} />
