<script lang="ts">
  import { t } from "#lib/i18n";
  import { dequeueDialog, dialogQueue } from "#lib/stores/appDialogs";
  import { Button, ConfirmDialog, Modal, TextInput } from "#lib/components/ui";

  /** Shows the first queued `askConfirm`/`askText`/`tellUser` request; mounted once in the root layout. */
  let current = $derived($dialogQueue[0]);
  let value = $state("");

  // A new prompt starts empty.
  $effect(() => {
    if (current?.kind === "prompt") value = "";
  });

  function close() {
    if (!current) return;
    const request = current;
    // Dismissing counts as "no" / cancel / acknowledged.
    if (request.kind === "confirm") request.settle(false);
    else if (request.kind === "prompt") request.settle(null);
    else request.settle();
    dequeueDialog(request);
  }

  function confirm() {
    if (!current) return;
    const request = current;
    if (request.kind === "confirm") request.settle(true);
    else if (request.kind === "prompt") request.settle(value);
    else request.settle();
    dequeueDialog(request);
  }
</script>

{#if current?.kind === "confirm"}
  <ConfirmDialog
    open
    title={current.title ?? $t("common.dialog.confirmTitle")}
    message={current.message}
    confirmText={current.confirmText ?? $t("common.dialog.confirm")}
    cancelText={$t("common.cancel")}
    severity={current.severity}
    onConfirm={confirm}
    onCancel={close}
  />
{:else if current?.kind === "prompt"}
  <ConfirmDialog
    open
    title={current.title ?? $t("common.dialog.promptTitle")}
    message={current.message}
    confirmText={current.confirmText ?? $t("common.dialog.ok")}
    cancelText={$t("common.cancel")}
    confirmDisabled={!value.trim()}
    onConfirm={confirm}
    onCancel={close}
  >
    <TextInput type={current.type} bind:value autofocus onkeydown={(e) => { if (e.key === "Enter" && value.trim()) confirm(); }} />
  </ConfirmDialog>
{:else if current?.kind === "notice"}
  <Modal
    open
    size="small"
    role="alertdialog"
    title={current.title ?? (current.severity === "error" ? $t("common.dialog.errorTitle") : $t("common.dialog.noticeTitle"))}
    onClose={close}
  >
    <p class="m-0 leading-normal text-muted">{current.message}</p>
    {#snippet footer()}
      <Button variant="solid" onClick={close}>{$t("common.dialog.ok")}</Button>
    {/snippet}
  </Modal>
{/if}
