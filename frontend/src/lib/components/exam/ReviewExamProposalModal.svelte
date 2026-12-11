<script lang="ts">
  import { untrack } from "svelte";
  import type { ExamAcceptChoice, ExamContributionDetail } from "#lib/api/examContributions";
  import type { ExamRecord } from "#lib/db/schema";
  import { examHeaderChanges } from "#lib/exam/examHeaderDiff";
  import { defaultRetentionUntil } from "#lib/exam/retention";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, Field, Modal, Radio, Spinner, Textarea, controlClass, controlCompactClass } from "#lib/components/ui";
  import ContributionPart from "#lib/components/exercise-library/ContributionPart.svelte";
  import ExamHeaderChanges from "./ExamHeaderChanges.svelte";

  type Choice = Omit<ExamAcceptChoice, "keepExerciseIds" | "keepVersionIds">;

  /** The author reviews an exam proposal (issue #251): ticks the header and the exercises to take, may edit each merge, then applies them to the original or saves them as a new exam, or rejects. */
  interface Props {
    open?: boolean;
    /** Null while loading. */
    detail?: ExamContributionDetail | null;
    /** The author's original as it is now, for the header comparison; null when unreadable. */
    current?: ExamRecord | null;
    busy?: boolean;
    error?: string;
    /** The original changed while reviewing: keep the choices and merges on the next `detail`. */
    keepEdits?: boolean;
    onRetry?: () => void;
    /** Both get the id of the shown proposal, so a late switch can never decide another one. */
    onAccept: (id: string, choice: Choice) => void;
    onReject: (id: string, note: string) => void;
    onClose: () => void;
  }

  let { open = false, detail = null, current = null, busy = false, error = "", keepEdits = false, onRetry, onAccept, onReject, onClose }: Props = $props();

  let header = $state(true);
  let chosen: Record<string, boolean> = $state({});
  let merged: Record<string, string> = $state({});
  let mode = $state<Choice["mode"]>("in_place");
  let retentionUntil = $state(defaultRetentionUntil());
  let note = $state("");
  let rejecting = $state(false);

  let pending = $derived(detail?.status === "pending");
  let headerChanges = $derived(detail?.header && current ? examHeaderChanges(current, detail.header) : []);
  let partIds = $derived((detail?.parts ?? []).filter((p) => chosen[p.id]).map((p) => p.id));
  let takesHeader = $derived(!!detail?.header && header);
  let canAccept = $derived(!!detail && !detail.targetGone && (partIds.length > 0 || takesHeader) && (mode === "in_place" || !!retentionUntil));

  function accept() {
    if (!detail) return;
    const merges: Record<string, string> = {};
    for (const p of detail.parts) if (chosen[p.id] && merged[p.id] !== (p.latexBody ?? "")) merges[p.id] = merged[p.id];
    onAccept(detail.id, { mode, header: takesHeader, partIds, merges, retentionUntil: mode === "new_exam" ? retentionUntil : undefined });
  }

  function resetBuffers(d: ExamContributionDetail | null, keep: boolean) {
    if (!keep) {
      header = true;
      chosen = Object.fromEntries((d?.parts ?? []).map((p) => [p.id, true]));
      merged = Object.fromEntries((d?.parts ?? []).map((p) => [p.id, p.latexBody ?? ""]));
      mode = "in_place";
      retentionUntil = defaultRetentionUntil();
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
    <div class="flex flex-col gap-3 text-content">
      <p class="m-0 font-semibold">{detail.examTitle || $t("dashboard.examList.untitledExam")}</p>
      <p class="m-0 text-sm text-muted">{$t("exercises.contributions.from", { email: detail.counterpartEmail ?? "" })}</p>
      {#if detail.message}
        <blockquote class="m-0 rounded-md border-l-4 border-line bg-surface-sunken px-3 py-2">{detail.message}</blockquote>
      {/if}
      {#if !pending}
        <Alert severity="info">{$t("exercises.contributions.alreadyDecided")}</Alert>
      {:else if detail.targetGone}
        <Alert severity="warning">{$t("examSharing.proposals.targetGone")}</Alert>
      {:else}
        <p class="m-0">{$t("examSharing.proposals.reviewIntro")}</p>
        {#if keepEdits}
          <Alert severity="warning">{$t("exercises.contributions.reviewModal.originalChanged")}</Alert>
        {:else if detail.stale}
          <Alert severity="warning">{$t("examSharing.proposals.stale")}</Alert>
        {/if}
        {#if detail.header}
          <section class="flex flex-col gap-1 rounded-md border border-line p-3">
            <Checkbox bind:checked={header} label={$t("examSharing.proposals.header")} />
            <p class="m-0 text-sm text-muted">{$t("examSharing.proposals.headerNote")}</p>
            {#if header && current}
              <ExamHeaderChanges changes={headerChanges} fromLabel={$t("examSharing.proposals.current")} toLabel={$t("exercises.contributions.proposal")} />
            {/if}
          </section>
        {/if}
        {#if detail.parts.length > 0}
          <h3 class="m-0 text-base font-semibold">{$t("examSharing.resync.exercises")}</h3>
        {/if}
        {#each detail.parts as part (part.id)}
          <section class="rounded-md border border-line p-3">
            <ContributionPart {part} context="exam" selectable bind:checked={chosen[part.id]} bind:value={merged[part.id]} />
          </section>
        {/each}
        <fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
          <legend class="mb-1 p-0 text-sm font-semibold text-muted">{$t("examSharing.proposals.modeLabel")}</legend>
          <Radio name="exam-proposal-mode" value="in_place" group={mode} label={$t("examSharing.proposals.modeInPlace")} onchange={() => (mode = "in_place")} />
          <p class="m-0 ml-6 text-sm text-muted">{$t("examSharing.proposals.modeInPlaceHint")}</p>
          <Radio name="exam-proposal-mode" value="new_exam" group={mode} label={$t("examSharing.proposals.modeNewExam")} onchange={() => (mode = "new_exam")} />
          <p class="m-0 ml-6 text-sm text-muted">{$t("examSharing.proposals.modeNewExamHint")}</p>
          {#if mode === "new_exam"}
            <Field compact class="ml-6 max-w-narrow" label={$t("exam.metadataEditor.retentionUntil")} info={$t("exam.metadataEditor.retentionHint")}>
              {#snippet children({ id })}
                <input {id} type="date" bind:value={retentionUntil} class="{controlClass} {controlCompactClass}" />
              {/snippet}
            </Field>
          {/if}
        </fieldset>
      {/if}
      {#if pending && rejecting}
        <label class="flex flex-col gap-1 text-sm text-muted">
          {$t("exercises.contributions.reviewModal.rejectNote")}
          <Textarea bind:value={note} rows={2} maxlength={1000} />
        </label>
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
        {#if !detail.targetGone}
          <Button loading={busy} disabled={!canAccept} onClick={accept}>
            {mode === "new_exam" ? $t("examSharing.proposals.acceptNewExam") : $t("examSharing.proposals.acceptInPlace")}
          </Button>
        {/if}
      {/if}
    {/if}
  {/snippet}
</Modal>
