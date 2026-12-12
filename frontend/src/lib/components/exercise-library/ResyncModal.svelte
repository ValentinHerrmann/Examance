<script lang="ts" module>
  import type { ExamRecord } from "#lib/db/schema";
  import type { ExamStructureView } from "#lib/exam/examStructure";

  /** One row of the update dialog: a variant of an exercise group, or an exercise of an exam. */
  export interface ResyncSection {
    key: string;
    label: string;
    kind: "changed" | "new" | "removed" | "unchanged" | "local";
    /** What a tick does: take the source's text, or remove the own row; null offers no choice. */
    choice: "take" | "remove" | null;
    mine: string;
    theirs: string;
    points?: { own: number; source: number };
    /** Edited here since the last update. */
    editedHere?: boolean;
    /** Kept whatever is chosen (a graded exam exercise): a note instead of a checkbox. */
    kept?: boolean;
    /** The source's and the own row, for the PDF tabs' files. */
    sourceId: string | null;
    ownId: string | null;
  }

  /** The exam kind's content (issue #251): its rows and what is said above them. */
  export interface ExamResyncView {
    title: string;
    /** The original's sharer; null once the original is no longer shared. */
    sourceEmail: string | null;
    upToDate: boolean;
    locallyModified: boolean;
    /** Content fields (server names, `logo`) the original changed. */
    fields: string[];
    /** Order, versions, MC blocks or page breaks differ. */
    structure: boolean;
    /** The fork and the original, for the field table. */
    current: ExamRecord | null;
    proposed: ExamRecord | null;
    outline: { current: ExamStructureView; proposed: ExamStructureView } | null;
    logos?: { current: () => Promise<Uint8Array | null>; proposed: () => Promise<Uint8Array | null> };
    /** Results could not be read: nothing may be applied. */
    blocked: boolean;
    sections: ResyncSection[];
  }

  /** The exam kind's field and structure choice, besides the rows. */
  export interface ExamResyncExtra {
    fields: string[];
    structure: boolean;
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import type { ExamMergePreviewData } from "#lib/api/examSharing";
  import type { ResyncPreview } from "#lib/api/exerciseSharing";
  import { initialMergeChoice, takesAnything, ticked, type ExamMergeChoice } from "#lib/exam/examMergeChoice";
  import { resyncVariantLabel } from "#lib/exercise-library/groupExercises";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, Checkbox, Modal, Spinner } from "#lib/components/ui";
  import ExamMergeParts from "#lib/components/exam/ExamMergeParts.svelte";
  import ExamMergePreview from "#lib/components/exam/ExamMergePreview.svelte";
  import MergeReviewLayout from "#lib/components/exam/MergeReviewLayout.svelte";
  import ExerciseChangeTabs from "./ExerciseChangeTabs.svelte";
  import MergeEditor from "./MergeEditor.svelte";

  /** Review what an update takes over from the source, choose rows and edit the merge: variants of a copied exercise group (issue #65) or exercises of a forked exam (issue #251). */
  interface Props {
    open?: boolean;
    kind?: "exercise" | "exam";
    /** Exercise kind; null while loading. */
    preview?: ResyncPreview | null;
    /** Exam kind; null while loading. */
    exam?: ExamResyncView | null;
    busy?: boolean;
    error?: string;
    /** Reloads the preview after a failed load. */
    onRetry?: () => void;
    /** Exam kind: the fork as the update with this choice would leave it. */
    loadPreview?: (selected: Set<string>, overrides: Record<string, string>, extra: ExamResyncExtra) => Promise<ExamMergePreviewData>;
    /** `selected`: ticked row keys (source rows to take, exam rows to remove); `overrides`: hand-merged LaTeX by key; `extra`: the exam's fields and structure. */
    onApply: (selected: Set<string>, overrides: Record<string, string>, extra: ExamResyncExtra) => void;
    onClose: () => void;
  }

  let { open = false, kind = "exercise", preview = null, exam = null, busy = false, error = "", onRetry, loadPreview, onApply, onClose }: Props = $props();

  // Local edit buffer, reset whenever new content arrives: `parts` are rows to take, `removed` rows to remove.
  let choice: ExamMergeChoice = $state(initialMergeChoice({ fields: [], structure: false, parts: [], removed: [] }));
  let examQueued = $state(false);

  let isExam = $derived(kind === "exam");
  let loaded = $derived(isExam ? !!exam : !!preview);
  let sections = $derived(isExam ? (exam?.sections ?? []) : exerciseSections(preview));
  let selectedCount = $derived(sections.filter((s) => s.choice === "take" && choice.parts[s.key]).length);
  let locallyModified = $derived(isExam ? !!exam?.locallyModified : (preview?.variants.some((v) => v.locallyModified && v.kind === "changed") ?? false));

  const TEXT = {
    exercise: {
      title: "exercises.sharing.resyncModal.title",
      loading: "exercises.sharing.resyncModal.loading",
      intro: "exercises.sharing.resyncModal.intro",
      locallyModified: "exercises.sharing.resyncModal.locallyModified",
      source: "exercises.sharing.resyncModal.source",
    },
    exam: {
      title: "examSharing.resync.title",
      loading: "examSharing.resync.loading",
      intro: "examSharing.resync.intro",
      locallyModified: "examSharing.resync.locallyModified",
      source: "forks.original",
    },
  } as const;

  const KIND_KEYS = {
    exercise: {
      changed: "exercises.sharing.resyncModal.kindChanged",
      new: "exercises.sharing.resyncModal.kindNew",
      removed: "exercises.sharing.resyncModal.kindRemoved",
      unchanged: "exercises.sharing.resyncModal.kindUnchanged",
      local: "exercises.sharing.resyncModal.kindLocal",
    },
    exam: {
      changed: "examSharing.resync.kindChanged",
      new: "examSharing.resync.kindNew",
      removed: "examSharing.resync.kindRemoved",
      unchanged: "examSharing.resync.kindUnchanged",
      local: "exercises.sharing.resyncModal.kindLocal",
    },
  } as const;

  const kindSeverity = { changed: "warning", new: "info", removed: "secondary", unchanged: "success", local: "secondary" } as const;

  let text = $derived(TEXT[kind]);
  let kindKeys = $derived(KIND_KEYS[kind]);

  function exerciseSections(p: ResyncPreview | null): ResyncSection[] {
    return (p?.variants ?? []).map((v, i) => {
      const take = (v.kind === "changed" || v.kind === "new") && !!v.sourceExerciseId;
      const pointsDiffer = v.kind === "changed" && !!v.own && !!v.source && v.own.maxPoints !== v.source.maxPoints;
      return {
        key: v.sourceExerciseId ?? v.own?.id ?? String(i),
        label: resyncVariantLabel(v, "source"),
        kind: v.kind,
        choice: take ? "take" : null,
        mine: v.own?.latexBody ?? "",
        theirs: v.source?.latexBody ?? "",
        points: pointsDiffer ? { own: v.own!.maxPoints, source: v.source!.maxPoints } : undefined,
        sourceId: v.sourceExerciseId,
        ownId: v.own?.id ?? null,
      };
    });
  }

  /** What the ticks and merges take, as `onApply` and the preview get it. */
  function applied(): [Set<string>, Record<string, string>, ExamResyncExtra] {
    const selected = new Set([...ticked(choice.parts), ...ticked(choice.removed)]);
    const overrides: Record<string, string> = {};
    for (const s of sections) {
      const text = choice.merges[s.key] as string | undefined;
      if (s.choice === "take" && selected.has(s.key) && text !== undefined && text !== s.theirs) overrides[s.key] = text;
    }
    return [selected, overrides, { fields: ticked(choice.fields), structure: choice.structure }];
  }

  let choiceKey = $derived(JSON.stringify(applied(), (_k, v) => (v instanceof Set ? [...v] : v)));

  function previewChoice(): Promise<ExamMergePreviewData | null> {
    return loadPreview && takesAnything(choice) ? loadPreview(...applied()) : Promise.resolve(null);
  }

  function resetBuffers(list: ResyncSection[], view: ExamResyncView | null) {
    choice = initialMergeChoice({
      fields: view?.fields ?? [],
      structure: !!view?.structure,
      parts: list.filter((s) => s.choice === "take").map((s) => s.key),
      removed: list.filter((s) => s.choice === "remove").map((s) => s.key),
      merges: Object.fromEntries(list.filter((s) => s.choice === "take").map((s) => [s.key, s.theirs])),
    });
    examQueued = false;
  }

  $effect.pre(() => {
    const list = sections;
    const view = exam;
    untrack(() => resetBuffers(list, view));
  });
</script>

{#snippet retry()}
  <Button size="sm" variant="outlined" severity="secondary" onClick={onRetry}>{$t("common.retry")}</Button>
{/snippet}

{#snippet sectionList()}
  {#each sections as s (s.key)}
    <section class="flex flex-col gap-2 rounded-md border border-line p-3">
      <div class="flex flex-wrap items-center gap-2">
        {#if s.choice === "take"}
          <Checkbox bind:checked={choice.parts[s.key]} label={s.label} />
        {:else}
          <span class="font-semibold text-content">{s.label}</span>
        {/if}
        <Badge severity={kindSeverity[s.kind]}>{$t(kindKeys[s.kind])}</Badge>
        {#if s.points}
          <Badge>{$t("exercises.sharing.resyncModal.points", { own: s.points.own, source: s.points.source })}</Badge>
        {/if}
        {#if s.editedHere}<Badge severity="warning">{$t("examSharing.resync.editedHere")}</Badge>{/if}
      </div>
      {#if s.kept}
        <p class="m-0 text-sm text-muted">{$t("examSharing.resync.graded")}</p>
      {:else if s.choice === "remove"}
        <Checkbox bind:checked={choice.removed[s.key]} label={$t("examSharing.resync.takeRemoved")} />
        {#if s.ownId}
          <ExerciseChangeTabs id="resync:{s.key}" name={s.label} latex={s.mine} files={{ ownerId: s.ownId }} prefetch={examQueued} />
        {/if}
      {:else if s.choice === "take" && choice.parts[s.key] && s.sourceId}
        <ExerciseChangeTabs
          id="resync:{s.key}"
          name={s.label}
          latex={choice.merges[s.key] ?? s.theirs}
          files={{ ownerId: s.sourceId }}
          current={s.ownId ? { latex: s.mine, files: { ownerId: s.ownId } } : null}
          prefetch={examQueued}
        >
          <MergeEditor mine={s.mine} theirs={s.theirs} bind:value={choice.merges[s.key]} mineLabel={$t("exercises.sharing.resyncModal.own")} theirsLabel={$t(text.source)} />
        </ExerciseChangeTabs>
      {/if}
    </section>
  {/each}
{/snippet}

<Modal {open} size={isExam ? "full" : "large"} title={$t(text.title)} {onClose} {error} errorActions={!loaded && onRetry ? retry : undefined}>
  {#if !loaded && !error}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner /> {$t(text.loading)}</div>
  {:else if isExam && exam}
    {@const view = exam}
    <div class="flex flex-col gap-3 text-content">
      <p class="m-0 font-semibold">{view.title}</p>
      {#if view.sourceEmail === null}
        <!-- An exam whose original is gone has nothing to choose from. -->
        <Alert severity="warning">{$t("examSharing.resync.unavailable")}</Alert>
      {:else}
        <MergeReviewLayout>
          {#snippet changesPane()}
            <p class="m-0 text-sm text-muted">{$t("examSharing.resync.from", { email: view.sourceEmail ?? "" })}</p>
            <p class="m-0">{$t(text.intro)}</p>
            {#if view.upToDate && !locallyModified}
              <Alert severity="success">{$t("examSharing.resync.upToDate")}</Alert>
            {/if}
            {#if locallyModified}
              <Alert severity="warning">{$t(text.locallyModified)}</Alert>
            {/if}
            <ExamMergeParts
              bind:choice
              fields={view.fields}
              current={view.current}
              proposed={view.proposed}
              currentLabel={$t("examSharing.merge.yourExam")}
              proposedLabel={$t("forks.original")}
              logos={view.logos}
              structure={view.structure}
              outline={view.outline}
              hasExercises={sections.length > 0}
            >
              {@render sectionList()}
            </ExamMergeParts>
          {/snippet}
          {#snippet previewPane()}
            <ExamMergePreview load={previewChoice} {choiceKey} onQueued={() => (examQueued = true)} />
          {/snippet}
        </MergeReviewLayout>
      {/if}
    </div>
  {:else if loaded}
    <div class="flex flex-col gap-3 text-content">
      <p class="m-0">{$t(text.intro)}</p>
      {#if locallyModified}
        <Alert severity="warning">{$t(text.locallyModified)}</Alert>
      {/if}
      {#if !sections.some((s) => s.choice === "take")}
        <Alert severity="info">{$t("exercises.sharing.resyncModal.nothing")}</Alert>
      {/if}
      {@render sectionList()}
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    {#if isExam}
      <Button loading={busy} disabled={!exam || exam.sourceEmail === null || exam.blocked || !takesAnything(choice)} onClick={() => onApply(...applied())}>{$t("examSharing.resync.submit")}</Button>
    {:else}
      <Button loading={busy} disabled={!preview || selectedCount === 0} onClick={() => onApply(...applied())}>
        {$t("exercises.sharing.resyncModal.applySelected", { count: selectedCount })}
      </Button>
    {/if}
  {/snippet}
</Modal>
