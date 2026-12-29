<script lang="ts">
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import FactorCard from "./FactorCard.svelte";
  /** The recovery code: not a sign-in factor, the last way back to the data. It is unrecoverable (server holds a wrap it cannot open), so only a replacement minted from the open vault is offered. */
  import { Alert, Button } from "#lib/components/ui";
  import { keyCopyFailureText } from "#lib/auth/signInErrors";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import type { MfaStatus } from "#lib/api/mfa";
  import { ConfirmationCancelledError, regenerateRecoveryCode, vaultFromSession } from "#lib/services/keyEnvelopeService";
  import FactorConfirmDialog from "./FactorConfirmDialog.svelte";
  import SetupCodesDialog from "./SetupCodesDialog.svelte";

  interface Props {
    status: MfaStatus;
    teacherId: string;
    onChanged: () => void;
  }

  let { status, teacherId, onChanged }: Props = $props();

  let errorMsg = $state("");
  useTopicPanel({ onLeave: () => (errorMsg = "") });
  let isWorking = $state(false);
  let freshCode: string | null = $state(null);
  let confirmDialog: FactorConfirmDialog;

  async function regenerate() {
    errorMsg = "";
    const vault = vaultFromSession();
    if (!vault) {
      errorMsg = $t("security.password.needsUnlock");
      return;
    }

    isWorking = true;
    try {
      freshCode = await regenerateRecoveryCode(teacherId, vault, confirmDialog.confirm);
      onChanged();
    } catch (err: unknown) {
      if (err instanceof ConfirmationCancelledError) return;
      errorMsg = keyCopyFailureText(err) ?? $t("security.recovery.regenerateFailed");
    } finally {
      isWorking = false;
    }
  }
</script>

<FactorCard
  title={$t("security.recovery.title")}
  enrolled={status.has_recovery_code}
  tone={status.has_recovery_code ? "default" : "warning"}
>

  <p class="m-0 text-sm text-muted">{$t("security.recovery.intro")}</p>

  {#if status.has_recovery_code}
    <p class="m-0 text-xs text-muted">
      {status.recovery_created_at
        ? $t("security.page.added", { date: $fmt.date(new Date(status.recovery_created_at)) })
        : $t("security.page.addedUnknown")}
    </p>
  {:else}
    <Alert severity="warning">{$t("security.page.recoveryMissing")}</Alert>
  {/if}

  {#if errorMsg}
    <p class="m-0 text-sm text-danger-fg" role="alert">{errorMsg}</p>
  {/if}

  <p class="m-0 text-xs text-muted">{$t("security.recovery.regenerateHint")}</p>

  <div>
    <Button severity="secondary" disabled={isWorking} loading={isWorking} onClick={regenerate}>
      {$t("security.recovery.regenerate")}
    </Button>
  </div>
</FactorCard>

<FactorConfirmDialog bind:this={confirmDialog} />

{#if freshCode}
  <SetupCodesDialog recoveryCode={freshCode} onConfirm={() => (freshCode = null)} />
{/if}
