<script lang="ts" module>
  import type { ExamRecord } from "#lib/db/schema";
  import type { ExamStructureView } from "#lib/exam/examStructure";

  /** One proposable exercise: an own row against the original's (empty for an added one). */
  export interface ContributeRow {
    /** The own exercise id that is sent. */
    id: string;
    /** The original's row it changes; null for an added one. */
    sourceId: string | null;
    label: string;
    kind: "version" | "variant" | "group";
    original: string;
    mine: string;
  }

  /** The exam kind's content (issue #251): the changed fields, the structure, the proposable exercises and removals. */
  export interface ExamContributeView {
    examId: string;
    title: string;
    /** Content fields (server names, `logo`) that differ from the original. */
    fields: string[];
    structure: boolean;
    original: ExamRecord;
    mine: ExamRecord;
    outline: { current: ExamStructureView; proposed: ExamStructureView } | null;
    logos: { current: () => Promise<Uint8Array | null>; proposed: () => Promise<Uint8Array | null> };
    rows: ContributeRow[];
    /** The original's exercises the fork removed. */
    removed: { id: string; name: string; latex: string }[];
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import type { ExamPick } from "#lib/api/examContributions";
  import type { ExamMergePreviewData } from "#lib/api/examSharing";
  import type { ResyncPreview, ResyncVariant } from "#lib/api/exerciseSharing";
  import { initialMergeChoice, takesAnything, ticked, type ExamMergeChoice } from "#lib/exam/examMergeChoice";
  import { t } from "#lib/i18n";
  import { resyncVariantLabel } from "#lib/exercise-library/groupExercises";
  import { Alert, Button, Checkbox, Modal, Spinner, Textarea } from "#lib/components/ui";
  import ExamMergeParts from "#lib/components/exam/ExamMergeParts.svelte";
  import ExamMergePreview from "#lib/components/exam/ExamMergePreview.svelte";
  import MergeReviewLayout from "#lib/components/exam/MergeReviewLayout.svelte";
  import ContributionKindBadge from "./ContributionKindBadge.svelte";
  import ContributionPart from "./ContributionPart.svelte";
  import ExerciseChangeTabs from "./ExerciseChangeTabs.svelte";
  import LatexSideBySideDiff from "./LatexSideBySideDiff.svelte";

  /** Propose changes of a linked copy to the original's author: variants of an exercise group (issue #65) or parts of a forked exam (issue #251). */
  interface Props {
    open?: boolean;
    kind?: "exercise" | "exam";
    /** Exercise kind: the copy's resync preview (null while loading); it tells which variants can be proposed. */
    preview?: ResyncPreview | null;
    /** Exam kind; null while loading. */
    exam?: ExamContributeView | null;
    email?: string;
    busy?: boolean;
    error?: string;
    /** Reloads the preview after a failed load. */
    onRetry?: () => void;
    /** Exam kind: the original as its author would get it taking `pick`. */
    loadPreview?: (pick: ExamPick) => Promise<ExamMergePreviewData>;
    /** Exercises use `pick.exerciseIds` only. */
    onSubmit: (pick: ExamPick, message: string) => void;
    onClose: () => void;
  }

  let { open = false, kind = "exercise", preview = null, exam = null, email = "", busy = false, error = "", onRetry, loadPreview, onSubmit, onClose }: Props = $props();

  let choice: ExamMergeChoice = $state(initialMergeChoice({ fields: [], structure: false, parts: [], removed: [] }));
  let message = $state("");
  let examQueued = $state(false);

  /** Changed in the copy (proposed as a new version) or added to it (proposed as a new variant). */
  function contributable(v: ResyncVariant): boolean {
    if (!v.own) return false;
    return v.kind === "local" || (!!v.source && v.locallyModified && (v.kind === "changed" || v.kind === "unchanged"));
  }

  const exerciseRow = (v: ResyncVariant): ContributeRow => ({
    id: v.own!.id,
    sourceId: v.source?.id ?? null,
    label: resyncVariantLabel(v, "own"),
    kind: v.kind === "local" ? "variant" : "version",
    original: v.source?.latexBody ?? "",
    mine: v.own?.latexBody ?? "",
  });

  let isExam = $derived(kind === "exam");
  let loaded = $derived(isExam ? !!exam : !!preview);
  let rows = $derived(isExam ? (exam?.rows ?? []) : (preview?.variants.filter(contributable).map(exerciseRow) ?? []));
  let pick = $derived<ExamPick>({ fields: ticked(choice.fields), structure: choice.structure, exerciseIds: ticked(choice.parts), removedIds: ticked(choice.removed) });
  let anything = $derived(rows.length > 0 || (!!exam && isExam && (exam.fields.length > 0 || exam.structure || exam.removed.length > 0)));

  function previewPick(): Promise<ExamMergePreviewData | null> {
    return loadPreview && takesAnything(choice) ? loadPreview(pick) : Promise.resolve(null);
  }

  function resetBuffers(list: ContributeRow[], view: ExamContributeView | null) {
    choice = initialMergeChoice({ fields: view?.fields ?? [], structure: !!view?.structure, parts: list.map((r) => r.id), removed: (view?.removed ?? []).map((r) => r.id) });
    message = "";
    examQueued = false;
  }

  $effect.pre(() => {
    const list = rows;
    const view = exam;
    untrack(() => resetBuffers(list, view));
  });
</script>

{#snippet retry()}
  <Button size="sm" variant="outlined" severity="secondary" onClick={onRetry}>{$t("common.retry")}</Button>
{/snippet}

{#snippet rowList()}
  {#each rows as r (r.id)}
    <section class="flex flex-col gap-2 rounded-md border border-line p-3">
      <div class="flex flex-wrap items-center gap-2">
        <Checkbox bind:checked={choice.parts[r.id]} label={r.label} />
        <ContributionKindBadge kind={r.kind} />
      </div>
      {#if choice.parts[r.id]}
        <ExerciseChangeTabs
          id="contribute:{r.id}"
          name={r.label}
          latex={r.mine}
          files={{ ownerId: r.id }}
          current={r.sourceId ? { latex: r.original, files: { ownerId: r.sourceId } } : null}
          prefetch={examQueued}
        >
          <LatexSideBySideDiff left={r.original} right={r.mine} leftLabel={$t("exercises.contributions.original")} rightLabel={$t("exercises.contributions.yourCopy")} />
        </ExerciseChangeTabs>
      {/if}
    </section>
  {/each}
  {#each exam?.removed ?? [] as r (r.id)}
    <section class="rounded-md border border-line p-3">
      <ContributionPart removal={r} context="exam" selectable bind:checked={choice.removed[r.id]} prefetch={examQueued} />
    </section>
  {/each}
{/snippet}

{#snippet messageField()}
  {#if anything}
    <label class="flex flex-col gap-1 text-sm text-muted">
      {$t("exercises.contributions.contributeModal.message")}
      <Textarea bind:value={message} rows={3} maxlength={1000} />
    </label>
  {/if}
{/snippet}

<Modal {open} size={isExam ? "full" : "large"} title={$t("exercises.contributions.contributeModal.title")} {onClose} {error} errorActions={!loaded && onRetry ? retry : undefined}>
  {#if !loaded && !error}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner /> {$t("exercises.sharing.resyncModal.loading")}</div>
  {:else if isExam && exam}
    {@const view = exam}
    <MergeReviewLayout>
      {#snippet changesPane()}
        <p class="m-0 font-semibold text-content">{view.title}</p>
        <p class="m-0 text-content">{$t("examSharing.proposals.contributeIntro")}</p>
        <Alert severity="warning">{$t("exercises.contributions.contributeModal.email", { email })}</Alert>
        {#if !anything}
          <Alert severity="info">{$t("exercises.contributions.contributeModal.nothing")}</Alert>
        {/if}
        <ExamMergeParts
          bind:choice
          fields={view.fields}
          current={view.original}
          proposed={view.mine}
          currentLabel={$t("exercises.contributions.original")}
          proposedLabel={$t("exercises.contributions.yourCopy")}
          logos={view.logos}
          structure={view.structure}
          outline={view.outline}
          hasExercises={rows.length + view.removed.length > 0}
        >
          {@render rowList()}
        </ExamMergeParts>
        {@render messageField()}
      {/snippet}
      {#snippet previewPane()}
        <ExamMergePreview load={previewPick} choiceKey={JSON.stringify(pick)} onQueued={() => (examQueued = true)} />
      {/snippet}
    </MergeReviewLayout>
  {:else if loaded}
    <div class="flex flex-col gap-3">
      <p class="m-0 text-content">{$t("exercises.contributions.contributeModal.intro")}</p>
      <Alert severity="warning">{$t("exercises.contributions.contributeModal.email", { email })}</Alert>
      {#if !anything}
        <Alert severity="info">{$t("exercises.contributions.contributeModal.nothing")}</Alert>
      {/if}
      {@render rowList()}
      {@render messageField()}
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={!takesAnything(choice)} onClick={() => onSubmit(pick, message)}>
      {$t("exercises.contributions.contributeModal.submit")}
    </Button>
  {/snippet}
</Modal>
