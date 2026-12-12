<script lang="ts">
  import { untrack } from "svelte";
  import type { ContributionDetail } from "#lib/api/exerciseContributions";
  import { t } from "#lib/i18n";
  import { Alert, Button, Modal, Spinner, TextInput, Textarea } from "#lib/components/ui";
  import ContributionPart from "./ContributionPart.svelte";

  /** The author reviews a proposal, may edit it, then accepts or rejects it (issue #65). */
  interface Props {
    open?: boolean;
    /** Null while loading. */
    detail?: ContributionDetail | null;
    busy?: boolean;
    error?: string;
    /** The original changed while reviewing: keep the edit buffer on the next `detail`, with a warning. */
    keepEdits?: boolean;
    /** Reloads the detail after a failed load. */
    onRetry?: () => void;
    /** Both get the id of the shown proposal, so a late switch can never decide another one. */
    onAccept: (id: string, opts: { latexBody?: string; asVariant: boolean; variantKey?: string }) => void;
    onReject: (id: string, note: string) => void;
    onClose: () => void;
  }

  let { open = false, detail = null, busy = false, error = "", keepEdits = false, onRetry, onAccept, onReject, onClose }: Props = $props();

  let result = $state("");
  let variantKey = $state("");
  let note = $state("");
  let rejecting = $state(false);

  let pending = $derived(detail?.status === "pending");
  let asVariant = $derived(detail?.kind === "variant" || !!detail?.targetGone);

  function accept() {
    if (!detail) return;
    const edited = result !== (detail.latexBody ?? "");
    onAccept(detail.id, {
      latexBody: edited ? result : undefined,
      asVariant: detail.kind === "version" && detail.targetGone,
      variantKey: asVariant ? variantKey.trim() || undefined : undefined,
    });
  }

  function resetBuffers(d: ContributionDetail | null, keep: boolean) {
    if (!keep) {
      result = d?.latexBody ?? "";
      variantKey = d?.variantKey ?? "";
    }
    note = "";
    rejecting = false;
  }

  $effect.pre(() => {
    const d = detail;
    untrack(() => resetBuffers(d, keepEdits));
  });
</script>

{#snippet retry()}
  <Button size="sm" variant="outlined" severity="secondary" onClick={onRetry}>{$t("common.retry")}</Button>
{/snippet}

<Modal {open} size="large" title={$t("exercises.contributions.reviewModal.title")} {onClose} {error} errorActions={!detail && onRetry ? retry : undefined}>
  {#if !detail && !error}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner /> {$t("exercises.sharing.resyncModal.loading")}</div>
  {:else if detail}
    <div class="flex flex-col gap-3">
      <p class="m-0 text-sm text-muted">{$t("exercises.contributions.from", { email: detail.counterpartEmail ?? "" })}</p>
      {#if detail.message}
        <blockquote class="m-0 rounded-md border-l-4 border-line bg-surface-sunken px-3 py-2 text-content">{detail.message}</blockquote>
      {/if}
      {#if !pending}
        <Alert severity="info">{$t("exercises.contributions.alreadyDecided")}</Alert>
        <ContributionPart part={detail} editable={false} />
      {:else}
        <p class="m-0 text-content">{$t("exercises.contributions.reviewModal.intro")}</p>
        {#if keepEdits}
          <Alert severity="warning">{$t("exercises.contributions.reviewModal.originalChanged")}</Alert>
        {/if}
        <ContributionPart part={detail} bind:value={result}>
          {#if asVariant}
            <label class="flex flex-col gap-1 text-sm text-muted">
              {$t("exercises.contributions.reviewModal.variantKey")}
              <TextInput bind:value={variantKey} size="sm" />
            </label>
          {/if}
        </ContributionPart>
        {#if rejecting}
          <label class="flex flex-col gap-1 text-sm text-muted">
            {$t("exercises.contributions.reviewModal.rejectNote")}
            <Textarea bind:value={note} rows={2} maxlength={1000} />
          </label>
        {/if}
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    {#if detail && pending}
      {#if rejecting}
        <Button severity="danger" loading={busy} onClick={() => detail && onReject(detail.id, note)}>{$t("exercises.contributions.reviewModal.confirmReject")}</Button>
      {:else}
        <Button variant="outlined" severity="danger" disabled={busy} onClick={() => (rejecting = true)}>{$t("exercises.contributions.reviewModal.reject")}</Button>
        <Button loading={busy} onClick={accept}>
          {asVariant ? $t("exercises.contributions.reviewModal.acceptVariant") : $t("exercises.contributions.reviewModal.acceptVersion")}
        </Button>
      {/if}
    {/if}
  {/snippet}
</Modal>
