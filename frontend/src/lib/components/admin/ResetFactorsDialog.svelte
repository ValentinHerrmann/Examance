<script lang="ts">
  /** Resets an account's sign-in factors after the admin said why: a lost device keeps the password, suspected misuse blocks it too. */
  import type { AdminUser, FactorResetReason } from "#lib/api/admin";
  import { t } from "#lib/i18n";
  import { Alert, ConfirmDialog, OptionTile } from "#lib/components/ui";

  interface Props {
    /** The account in question; null keeps the dialog closed. */
    user: AdminUser | null;
    busy: boolean;
    onConfirm: (user: AdminUser, reason: FactorResetReason) => void;
    onCancel: () => void;
  }

  let { user, busy, onConfirm, onCancel }: Props = $props();

  const REASONS = ["device_lost", "suspected_misuse"] as const satisfies readonly FactorResetReason[];

  // No choice is made for the admin: the two differ in what happens to the password.
  let chosen = $state.raw<{ userId: string; reason: FactorResetReason } | null>(null);
  let reason = $derived(chosen && chosen.userId === user?.id ? chosen.reason : null);

  function close() {
    chosen = null;
    onCancel();
  }

  function confirm() {
    if (!user || !reason) return;
    onConfirm(user, reason);
    chosen = null;
  }
</script>

<ConfirmDialog
  open={user !== null}
  title={$t("admin.resetFactors.title")}
  message={$t("admin.resetFactors.message", { email: user?.email ?? "" })}
  confirmText={$t("admin.resetFactors.confirm")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  confirmDisabled={reason === null}
  onConfirm={confirm}
  onCancel={close}
>
  <fieldset class="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
    <legend class="mb-2 p-0 font-medium">{$t("admin.resetFactors.question")}</legend>
    {#each REASONS as value (value)}
      <OptionTile
        name="reset-factors-reason"
        {value}
        checked={reason === value}
        title={$t(`admin.resetFactors.${value}.title`)}
        text={value === "device_lost" && user?.password_blocked ? $t("admin.resetFactors.device_lost.textBlocked") : $t(`admin.resetFactors.${value}.text`)}
        disabled={busy}
        onToggle={() => user && (chosen = { userId: user.id, reason: value })}
      />
    {/each}
  </fieldset>
  {#if reason === "suspected_misuse"}
    <Alert severity="warning" class="mt-3">{$t("admin.resetFactors.mailboxFirst")}</Alert>
  {/if}
</ConfirmDialog>
