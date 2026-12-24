<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { t } from "#lib/i18n";
  import { dequeueDialog, dialogQueue, dismissAllDialogs, dismissDialog, staysOnNavigation, type SaveConflictChoice } from "#lib/stores/appDialogs";
  import { isUnlocked } from "#lib/stores/session";
  import { Button, ConfirmDialog, Modal, TextInput } from "#lib/components/ui";

  /** Shows the first queued `askConfirm`/`askText`/`tellUser`/`askSaveConflict` request; mounted once, last, in the root layout so it stacks above every other dialog. */
  // A question about waiting changes opens once the sign-in page is left, never over its dialogs (recovery codes).
  let current = $derived($dialogQueue.find((request) => page.url.pathname !== "/unlock" || !staysOnNavigation(request)));
  let value = $state("");
  // Only navigations that go ahead (not ones a guard cancelled, not closing the tab): a "delete?" asked on the old page must not act after Back.
  onNavigate(() => dismissAll(true));

  function dismissAll(navigated = false) {
    value = "";
    dismissAllDialogs({ navigated });
  }

  function close() {
    value = "";
    if (current) dismissDialog(current);
  }

  function confirm() {
    if (!current) return;
    const request = current;
    if (request.kind === "confirm") request.settle(true);
    else if (request.kind === "prompt") request.settle(value);
    else if (request.kind === "notice") request.settle();
    else return;
    // A password must not stay in the component once handed over.
    value = "";
    dequeueDialog(request);
  }

  function choose(choice: SaveConflictChoice) {
    if (current?.kind !== "saveConflict") return;
    const request = current;
    request.settle(choice);
    dequeueDialog(request);
  }

  // Locking or signing out cancels every open question, so nothing asked before acts after it.
  let wasUnlocked = false;
  $effect.pre(() => {
    const unlocked = $isUnlocked;
    if (wasUnlocked && !unlocked) dismissAll();
    wasUnlocked = unlocked;
  });
</script>

{#if current?.kind === "confirm"}
  <ConfirmDialog
    open
    topmost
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
    topmost
    title={current.title ?? $t("common.dialog.promptTitle")}
    message={current.message}
    confirmText={current.confirmText ?? $t("common.dialog.ok")}
    cancelText={$t("common.cancel")}
    confirmDisabled={!value.trim()}
    onConfirm={confirm}
    onCancel={close}
  >
    <TextInput
      type={current.type}
      bind:value
      autofocus
      aria-label={current.message}
      autocomplete={current.type === "password" ? "new-password" : "off"}
      onkeydown={(e) => { if (e.key === "Enter" && value.trim()) confirm(); }}
    />
  </ConfirmDialog>
{:else if current?.kind === "notice"}
  <Modal
    open
    topmost
    size="small"
    role="alertdialog"
    title={current.title ?? (current.severity === "error" ? $t("common.dialog.errorTitle") : $t("common.dialog.noticeTitle"))}
    onClose={close}
  >
    <p class="m-0 whitespace-pre-line leading-normal text-muted">{current.message}</p>
    {#snippet footer()}
      <Button variant="solid" onClick={close}>{$t("common.dialog.ok")}</Button>
    {/snippet}
  </Modal>
{:else if current?.kind === "saveConflict"}
  <Modal open topmost size="small" role="alertdialog" title={$t("common.saveConflict.title")} onClose={close}>
    <p class="m-0 whitespace-pre-line leading-normal text-muted">{$t(current.gradedSheet ? "common.saveConflict.sheetMessage" : "common.saveConflict.message")}</p>
    {#snippet footer()}
      <Button variant="text" onClick={close}>{$t("common.saveConflict.later")}</Button>
      <Button variant="outlined" onClick={() => choose("theirs")}>{$t("common.saveConflict.takeTheirs")}</Button>
      <Button variant="solid" onClick={() => choose("mine")}>{$t("common.saveConflict.keepMine")}</Button>
    {/snippet}
  </Modal>
{/if}
