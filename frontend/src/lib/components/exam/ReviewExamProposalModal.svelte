<script lang="ts">
  import { untrack } from "svelte";
  import type { ExamAcceptChoice, ExamContributionDetail } from "#lib/api/examContributions";
  import type { ExamMergePreviewData } from "#lib/api/examSharing";
  import type { ExamRecord } from "#lib/db/schema";
  import { changedMerges, initialMergeChoice, takesAnything, ticked, type ExamMergeChoice } from "#lib/exam/examMergeChoice";
  import type { ExamStructureView } from "#lib/exam/examStructure";
  import { defaultRetentionUntil } from "#lib/exam/retention";
  import { retentionWindow } from "#lib/stores/capabilities";
  import type { LatexResourceFile } from "#lib/latex/resources";
  import { t } from "#lib/i18n";
  import { Alert, Button, Field, Modal, Radio, Spinner, Textarea, controlClass, controlCompactClass } from "#lib/components/ui";
  import ContributionPart from "#lib/components/exercise-library/ContributionPart.svelte";
  import ExamMergeParts from "./ExamMergeParts.svelte";
  import ExamMergePreview from "./ExamMergePreview.svelte";
  import MergeReviewLayout from "./MergeReviewLayout.svelte";

  type Choice = Omit<ExamAcceptChoice, "keepExerciseIds" | "keepVersionIds">;
  type LogoLoad = () => Promise<Uint8Array | null>;

  /** The author reviews an exam proposal (issue #251): ticks the fields, the structure, the exercises and removals to take, may edit each merge, watches the compiled result, then applies it to the original or saves it as a new exam, or rejects. */
  interface Props {
    open?: boolean;
    /** Null while loading. */
    detail?: ExamContributionDetail | null;
    /** The author's original as it is now; null when unreadable. */
    current?: ExamRecord | null;
    /** Its structure, for the outline and the removals' LaTeX; null when unreadable. */
    currentStructure?: ExamStructureView | null;
    /** The current and the proposed logo, for the field table. */
    logos?: { current: LogoLoad; proposed: LogoLoad };
    /** The exam as accepting `choice` would leave it. */
    loadPreview: (id: string, choice: Choice) => Promise<ExamMergePreviewData | null>;
    /** A part's files, for its PDFs and the exam preview. */
    partFiles: (id: string, partId: string) => Promise<LatexResourceFile[]>;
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

  let { open = false, detail = null, current = null, currentStructure = null, logos, loadPreview, partFiles, busy = false, error = "", keepEdits = false, onRetry, onAccept, onReject, onClose }: Props = $props();

  let choice: ExamMergeChoice = $state(initialMergeChoice({ fields: [], structure: false, parts: [], removed: [] }));
  let mode = $state<Choice["mode"]>("in_place");
  let retentionUntil = $state(defaultRetentionUntil(Date.now(), retentionWindow()));
  let note = $state("");
  let rejecting = $state(false);
  let examQueued = $state(false);

  let pending = $derived(detail?.status === "pending");
  let incoming = $derived(Object.fromEntries((detail?.parts ?? []).map((p) => [p.id, p.latexBody ?? ""])));
  let accepted = $derived<Choice>({
    mode,
    fields: ticked(choice.fields),
    structure: choice.structure,
    partIds: ticked(choice.parts),
    removedIds: ticked(choice.removed),
    merges: changedMerges(choice, incoming),
    retentionUntil: mode === "new_exam" ? retentionUntil : undefined,
  });
  let choiceKey = $derived(JSON.stringify({ ...accepted, retentionUntil: undefined }));
  let canAccept = $derived(!!detail && !detail.targetGone && takesAnything(choice) && (mode === "in_place" || !!retentionUntil));
  /** The proposed structure named by the original's exercises and the proposal's parts. */
  let proposedStructure = $derived(
    detail?.structure
      ? {
          ...detail.structure,
          exercises: {
            ...currentStructure?.exercises,
            ...Object.fromEntries(detail.parts.map((p) => [p.kind === "group" ? `p:${p.id}` : (p.base?.id ?? p.id), { name: p.exerciseName ?? "", latex: p.latexBody ?? "", variant: p.variantKey ?? p.base?.variantKey ?? null, points: p.maxPoints }])),
          },
        }
      : null,
  );

  function previewChoice(): Promise<ExamMergePreviewData | null> {
    if (!detail) return Promise.resolve(null);
    return takesAnything(choice) ? loadPreview(detail.id, accepted) : Promise.resolve(null);
  }

  function resetBuffers(d: ExamContributionDetail | null, keep: boolean) {
    if (!keep) {
      choice = initialMergeChoice({
        fields: d?.fields ?? [],
        structure: !!d?.proposesStructure,
        parts: (d?.parts ?? []).map((p) => p.id),
        removed: (d?.removed ?? []).map((r) => r.sourceExerciseId),
        merges: Object.fromEntries((d?.parts ?? []).map((p) => [p.id, p.latexBody ?? ""])),
      });
      mode = "in_place";
      retentionUntil = defaultRetentionUntil(Date.now(), retentionWindow());
    }
    examQueued = false;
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

{#snippet changesOf(d: ExamContributionDetail)}
  <p class="m-0">{$t("examSharing.proposals.reviewIntro")}</p>
  {#if keepEdits}
    <Alert severity="warning">{$t("exercises.contributions.reviewModal.originalChanged")}</Alert>
  {:else if d.stale}
    <Alert severity="warning">{$t("examSharing.proposals.stale")}</Alert>
  {/if}
  <ExamMergeParts
    bind:choice
    fields={d.fields}
    {current}
    proposed={d.header}
    currentLabel={$t("examSharing.proposals.current")}
    proposedLabel={$t("exercises.contributions.proposal")}
    {logos}
    structure={d.proposesStructure}
    outline={currentStructure && proposedStructure ? { current: currentStructure, proposed: proposedStructure } : null}
    hasExercises={d.parts.length + d.removed.length > 0}
  >
    {#each d.parts as part (part.id)}
      <section class="rounded-md border border-line p-3">
        <ContributionPart {part} context="exam" resourcePath={`/exam-contributions/${d.id}/parts/${part.id}/resources`} selectable bind:checked={choice.parts[part.id]} bind:value={choice.merges[part.id]} prefetch={examQueued} />
      </section>
    {/each}
    {#each d.removed as r (r.sourceExerciseId)}
      <section class="rounded-md border border-line p-3">
        <ContributionPart
          removal={{ id: r.sourceExerciseId, name: r.name ?? currentStructure?.exercises[r.sourceExerciseId]?.name ?? "", latex: currentStructure?.exercises[r.sourceExerciseId]?.latex ?? "" }}
          context="exam"
          selectable
          bind:checked={choice.removed[r.sourceExerciseId]}
          prefetch={examQueued}
        />
      </section>
    {/each}
  </ExamMergeParts>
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
{/snippet}

<Modal {open} size="full" title={$t("exercises.contributions.reviewModal.title")} {onClose} {error} errorActions={!detail && onRetry ? retry : undefined}>
  {#if !detail && !error}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner /> {$t("exercises.sharing.resyncModal.loading")}</div>
  {:else if detail}
    {@const d = detail}
    <div class="flex flex-col gap-3 text-content">
      <p class="m-0 font-semibold">{d.examTitle || $t("dashboard.examList.untitledExam")}</p>
      <p class="m-0 text-sm text-muted">{$t("exercises.contributions.from", { email: d.counterpartEmail ?? "" })}</p>
      {#if d.message}
        <blockquote class="m-0 rounded-md border-l-4 border-line bg-surface-sunken px-3 py-2">{d.message}</blockquote>
      {/if}
      {#if !pending}
        <Alert severity="info">{$t("exercises.contributions.alreadyDecided")}</Alert>
      {:else if d.targetGone}
        <Alert severity="warning">{$t("examSharing.proposals.targetGone")}</Alert>
      {:else}
        <MergeReviewLayout>
          {#snippet changesPane()}{@render changesOf(d)}{/snippet}
          {#snippet previewPane()}
            <ExamMergePreview load={previewChoice} {choiceKey} partFiles={(partId) => partFiles(d.id, partId)} onQueued={() => (examQueued = true)} />
          {/snippet}
        </MergeReviewLayout>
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
          <Button loading={busy} disabled={!canAccept} onClick={() => detail && onAccept(detail.id, accepted)}>
            {mode === "new_exam" ? $t("examSharing.proposals.acceptNewExam") : $t("examSharing.proposals.acceptInPlace")}
          </Button>
        {/if}
      {/if}
    {/if}
  {/snippet}
</Modal>
