<script lang="ts">
  import { Alert, Button, ConfirmDialog } from "#lib/components/ui";
  import { apiErrorMessage } from "#lib/api/client";
  import { sendHeldWrites } from "#lib/courses/heldCourseWrites";
  import { t } from "#lib/i18n";
  import { dropHeldWrites, dropUnreadableWrites, flushOfflineQueue, heldReasons, heldWritesCount, undecidedWritesCount, unreadableWritesCount } from "#lib/services/offlineQueue";
  import { requestedModeSwitch } from "#lib/services/storageModeSwitch";
  import { refreshCapabilities } from "#lib/db/workspace";
  import { dialogQueue } from "#lib/stores/appDialogs";
  import { allowedStorageModes } from "#lib/stores/capabilities";
  import { storagePolicyStore } from "#lib/stores/storagePolicy";

  /** Changes that wait for the answer to a save conflict, and changes the server did not take, with the reason (storage location, a blocked module, a student erased since, another refusal); they stay stored here until the teacher decides. */
  let question = $state<"send" | "discard" | "discardUnreadable" | null>(null);
  let busy = $state(false);
  let failed = $state("");
  let deciding = $state(false);
  let notReached = $state(false);
  let mode = $derived($storagePolicyStore.storageMode);
  let canSwitch = $derived($allowedStorageModes.includes("all-server"));

  const ACTIONS = { send: sendHeldWrites, discard: dropHeldWrites, discardUnreadable: dropUnreadableWrites };

  $effect(() => {
    // A held write is the first sign of a mode changed on another device: this tab takes over the current one.
    if ($heldWritesCount > 0) void refreshCapabilities();
  });

  $effect.pre(() => {
    if ($undecidedWritesCount === 0) notReached = false;
  });

  /** Sends the undecided change again, which asks if the versions still differ. */
  async function decide() {
    deciding = true;
    notReached = false;
    await flushOfflineQueue({ ask: true }).catch(() => undefined);
    notReached = $undecidedWritesCount > 0 && !$dialogQueue.some((request) => request.kind === "saveConflict");
    deciding = false;
  }

  async function confirm() {
    if (!question) return;
    busy = true;
    failed = "";
    try {
      await ACTIONS[question]();
    } catch (err) {
      failed = apiErrorMessage(err, String(err));
    } finally {
      busy = false;
      question = null;
    }
  }
</script>

{#if $undecidedWritesCount > 0}
  <Alert severity="warning" title={$t("storagePolicy.held.heading")} class="mx-3 mt-2 sm:mx-4">
    {$t("storagePolicy.held.undecidedBody", { count: $undecidedWritesCount })}
    {#if notReached}{$t("storagePolicy.held.undecidedNotReached")}{/if}
    {#snippet actions()}
      <Button variant="outlined" severity="warning" size="sm" loading={deciding} onClick={decide}>{$t("storagePolicy.held.decideNow")}</Button>
    {/snippet}
  </Alert>
{/if}

{#if $heldWritesCount > 0}
  <Alert severity="warning" title={$t("storagePolicy.held.heading")} class="mx-3 mt-2 sm:mx-4">
    {$t("storagePolicy.held.body", { count: $heldWritesCount })}
    {#if $heldReasons.modules.length}{$t("storagePolicy.held.moduleBlocked", { names: $heldReasons.modules.map((name) => $t(`modules.names.${name}`)).join(", ") })}{/if}
    {#if $heldReasons.erasure}{$t("storagePolicy.held.erasure")}{/if}
    {#if $heldReasons.message}{$t("storagePolicy.held.refused", { reason: $heldReasons.message })}{/if}
    {#if mode === "all-server" && !$heldReasons.storage}{$t("storagePolicy.held.decide")}{:else if mode === "all-server"}{$t("storagePolicy.held.sendHint")}{:else if canSwitch}{$t("storagePolicy.held.switchHint")}{:else}{$t("storagePolicy.held.notAllowedHint")}{/if}
    {#if failed}{$t("storagePolicy.held.sendFailed", { reason: failed })}{/if}
    {#snippet actions()}
      {#if mode === "all-server"}
        <Button variant="outlined" severity="warning" size="sm" onClick={() => (question = "send")}>{$t("storagePolicy.held.send")}</Button>
      {:else if canSwitch}
        <Button variant="outlined" severity="warning" size="sm" onClick={() => requestedModeSwitch.set("all-server")}>{$t("storagePolicy.held.switch")}</Button>
      {/if}
      <Button variant="text" severity="secondary" size="sm" onClick={() => (question = "discard")}>{$t("storagePolicy.held.discard")}</Button>
    {/snippet}
  </Alert>
{/if}

{#if $unreadableWritesCount > 0}
  <Alert severity="warning" title={$t("storagePolicy.held.heading")} class="mx-3 mt-2 sm:mx-4">
    {$t("storagePolicy.held.unreadableBody", { count: $unreadableWritesCount })}
    {#snippet actions()}
      <Button variant="text" severity="secondary" size="sm" onClick={() => (question = "discardUnreadable")}>{$t("storagePolicy.held.discard")}</Button>
    {/snippet}
  </Alert>
{/if}

<ConfirmDialog
  open={question !== null}
  title={$t(question === "send" ? "storagePolicy.held.sendTitle" : "storagePolicy.held.discardTitle")}
  message={$t(question === "send" ? "storagePolicy.held.sendConfirm" : "storagePolicy.held.discardConfirm", { count: question === "discardUnreadable" ? $unreadableWritesCount : $heldWritesCount })}
  confirmText={$t(question === "send" ? "storagePolicy.held.send" : "storagePolicy.held.discard")}
  cancelText={$t("storagePolicy.switch.cancel")}
  severity={question === "send" ? "primary" : "danger"}
  {busy}
  onConfirm={confirm}
  onCancel={() => (question = null)}
/>
