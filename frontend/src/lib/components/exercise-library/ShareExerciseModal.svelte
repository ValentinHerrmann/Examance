<script lang="ts">
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, CrossLink, Modal } from "#lib/components/ui";

  /** Share one exercise group or exam, the selected ones (issue #261) or all groups with every account, or stop sharing (issues #65, #251). `afterSave` is the question after saving a new exercise (issue #263) or creating an exam: No / Yes plus "Remember my decision". */
  interface Props {
    open?: boolean;
    /** What is shared; exams say that everything they print is shared and that their exercises join the library (issue #251). */
    kind?: "exercise" | "exam";
    /** `single` acts on one item and `selected` on the items in `names` (`shared` = stop sharing them); the bulk modes on every own group (exercises only). */
    mode?: "single" | "selected" | "bulkShare" | "bulkUnshare" | "afterSave";
    names?: string[];
    /** The item is shared now: the dialog offers to stop. */
    shared?: boolean;
    /** The account's address, shown to every other account while shared. */
    email?: string;
    name?: string;
    busy?: boolean;
    error?: string;
    /** `afterSave` passes whether to remember the answer. */
    onConfirm: (remember: boolean) => void;
    /** `afterSave` only: the No button. */
    onDecline?: (remember: boolean) => void;
    onClose: () => void;
  }

  let { open = false, kind = "exercise", mode = "single", shared = false, email = "", name = "", names = [], busy = false, error = "", onConfirm, onDecline, onClose }: Props = $props();

  let confirmed = $state(false);
  let remember = $state(false);
  let exam = $derived(kind === "exam");
  let stopping = $derived(mode === "bulkUnshare" || (mode !== "bulkShare" && shared));
  let untitled = $derived(exam ? $t("dashboard.examList.untitledExam") : $t("exercises.untitled"));

  function examTitle(): string {
    if (mode === "selected") return stopping ? $t("examSharing.shareModal.selectedStopTitle", { count: names.length }) : $t("examSharing.shareModal.selectedTitle", { count: names.length });
    if (mode === "afterSave") return $t("examSharing.shareModal.afterCreateTitle");
    return stopping ? $t("examSharing.shareModal.stopTitle") : $t("examSharing.shareModal.title");
  }

  function exerciseTitle(): string {
    if (mode === "bulkShare") return $t("exercises.sharing.bulk.shareTitle");
    if (mode === "bulkUnshare") return $t("exercises.sharing.bulk.unshareTitle");
    if (mode === "selected") return stopping ? $t("exercises.bulk.unshareTitle", { count: names.length }) : $t("exercises.bulk.shareTitle", { count: names.length });
    if (mode === "afterSave") return $t("exercises.sharing.shareModal.afterSaveTitle");
    return stopping ? $t("exercises.sharing.shareModal.stopTitle") : $t("exercises.sharing.shareModal.title");
  }

  let title = $derived(exam ? examTitle() : exerciseTitle());
  // Remembering a Yes is standing consent for future items, so the tick says so (same text as Settings).
  function confirmText(): string {
    if (mode === "afterSave" && remember) return exam ? $t("settings.shareExamDefault.alwaysConfirm") : $t("settings.shareDefault.alwaysConfirm");
    return exam ? $t("examSharing.shareModal.confirm") : $t("exercises.sharing.shareModal.confirm");
  }
  let confirmLabel = $derived(confirmText());

  $effect.pre(() => {
    if (open) {
      confirmed = false;
      remember = false;
    }
  });
</script>

<Modal {open} size="medium" {title} {onClose} {error}>
  {#if mode === "single" || mode === "afterSave"}
    <p class="m-0 mb-3 font-semibold text-content">{name || untitled}</p>
  {:else if mode === "selected"}
    <ul class="m-0 mb-3 max-h-40 overflow-y-auto pl-5 font-semibold text-content">
      {#each names as n, i (i)}<li>{n || untitled}</li>{/each}
    </ul>
  {/if}
  {#if stopping && exam}
    <div class="flex flex-col gap-3 text-content">
      <p class="m-0">{$t("examSharing.shareModal.stopBody")}</p>
      <CrossLink href="/exercises" class="self-start">{$t("examSharing.shareModal.libraryLink")}</CrossLink>
    </div>
  {:else if stopping}
    <p class="m-0 text-content">
      {mode === "bulkUnshare" ? $t("exercises.sharing.bulk.unshareBody") : $t("exercises.sharing.shareModal.stopBody")}
    </p>
  {:else}
    <div class="flex flex-col gap-3 text-content">
      {#if exam}
        <p class="m-0">{$t("examSharing.shareModal.intro")}</p>
        <Alert severity="warning">{$t("examSharing.shareModal.fields")}</Alert>
        <p class="m-0">{$t("examSharing.shareModal.library")}</p>
        <p class="m-0">{$t("examSharing.shareModal.results")}</p>
        <Alert severity="warning">{$t("examSharing.shareModal.email", { email })}</Alert>
        <p class="m-0">{$t("examSharing.shareModal.copies")}</p>
      {:else}
        <p class="m-0">{mode === "bulkShare" ? $t("exercises.sharing.bulk.shareIntro") : $t("exercises.sharing.shareModal.intro")}</p>
        <p class="m-0">{$t("exercises.sharing.shareModal.variants")}</p>
        <Alert severity="warning">{$t("exercises.sharing.shareModal.email", { email })}</Alert>
        <p class="m-0">{$t("exercises.sharing.shareModal.copies")}</p>
      {/if}
      <Checkbox bind:checked={confirmed} label={confirmLabel} />
      {#if mode === "afterSave"}
        <div class="border-t border-line pt-3">
          <Checkbox bind:checked={remember} label={$t("exercises.sharing.shareModal.remember")} />
          <p class="m-0 mt-1 text-sm text-muted">{$t("exercises.sharing.shareModal.rememberHint")}</p>
        </div>
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    {#if mode === "afterSave"}
      <Button variant="outlined" severity="secondary" disabled={busy} onClick={() => onDecline?.(remember)}>{$t("exercises.sharing.shareModal.afterSaveNo")}</Button>
      <Button loading={busy} disabled={!confirmed} onClick={() => onConfirm(remember)}>{$t("exercises.sharing.shareModal.afterSaveYes")}</Button>
    {:else}
      <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
      {#if stopping}
        <Button severity="danger" loading={busy} onClick={() => onConfirm(false)}>{$t("exercises.sharing.stopSharing")}</Button>
      {:else}
        <Button loading={busy} disabled={!confirmed} onClick={() => onConfirm(false)}>{$t("exercises.sharing.shareModal.submit")}</Button>
      {/if}
    {/if}
  {/snippet}
</Modal>
