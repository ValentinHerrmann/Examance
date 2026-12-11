<script lang="ts" module>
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
  }

  /** The exam kind's content (issue #251): its rows and what is said above them. */
  export interface ExamResyncView {
    title: string;
    /** The original's sharer; null once the original is no longer shared. */
    sourceEmail: string | null;
    upToDate: boolean;
    locallyModified: boolean;
    headerChanged: boolean;
    /** Results could not be read: nothing may be applied. */
    blocked: boolean;
    sections: ResyncSection[];
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import type { ResyncPreview } from "#lib/api/exerciseSharing";
  import { resyncVariantLabel } from "#lib/exercise-library/groupExercises";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, Checkbox, Modal, Spinner } from "#lib/components/ui";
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
    /** `selected`: ticked row keys (source rows to take, exam rows to remove); `overrides`: hand-merged LaTeX by key; `header`: the exam's header row. */
    onApply: (selected: Set<string>, overrides: Record<string, string>, header: boolean) => void;
    onClose: () => void;
  }

  let { open = false, kind = "exercise", preview = null, exam = null, busy = false, error = "", onRetry, onApply, onClose }: Props = $props();

  // Local edit buffers, reset whenever new content arrives.
  let chosen: Record<string, boolean> = $state({});
  let merged: Record<string, string> = $state({});
  let header = $state(true);

  let isExam = $derived(kind === "exam");
  let loaded = $derived(isExam ? !!exam : !!preview);
  let sections = $derived(isExam ? (exam?.sections ?? []) : exerciseSections(preview));
  let selectedCount = $derived(sections.filter((s) => s.choice === "take" && chosen[s.key]).length);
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
      };
    });
  }

  function apply() {
    const selected = new Set(sections.filter((s) => s.choice && chosen[s.key]).map((s) => s.key));
    const overrides: Record<string, string> = {};
    for (const s of sections) {
      if (s.choice === "take" && selected.has(s.key) && merged[s.key] !== undefined && merged[s.key] !== s.theirs) overrides[s.key] = merged[s.key];
    }
    onApply(selected, overrides, header);
  }

  function resetBuffers(list: ResyncSection[], view: ExamResyncView | null) {
    const nextChosen: Record<string, boolean> = {};
    const nextMerged: Record<string, string> = {};
    for (const s of list) {
      if (s.choice) nextChosen[s.key] = true;
      if (s.choice === "take") nextMerged[s.key] = s.theirs;
    }
    chosen = nextChosen;
    merged = nextMerged;
    header = view?.headerChanged ?? true;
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

<Modal {open} size="large" title={$t(text.title)} {onClose} {error} errorActions={!loaded && onRetry ? retry : undefined}>
  {#if !loaded && !error}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner /> {$t(text.loading)}</div>
  {:else if loaded}
    <div class="flex flex-col gap-3 text-content">
      {#if isExam && exam}
        <p class="m-0 font-semibold">{exam.title}</p>
        {#if exam.sourceEmail === null}
          <Alert severity="warning">{$t("examSharing.resync.unavailable")}</Alert>
        {:else}
          <p class="m-0 text-sm text-muted">{$t("examSharing.resync.from", { email: exam.sourceEmail })}</p>
          <p class="m-0">{$t(text.intro)}</p>
          {#if exam.upToDate && !locallyModified}
            <Alert severity="success">{$t("examSharing.resync.upToDate")}</Alert>
          {/if}
          {#if locallyModified}
            <Alert severity="warning">{$t(text.locallyModified)}</Alert>
          {/if}
          <section class="flex flex-col gap-1 rounded-md border border-line p-3">
            <Checkbox bind:checked={header} label={$t("examSharing.resync.header")} />
            <p class="m-0 text-sm text-muted">{exam.headerChanged ? $t("examSharing.resync.headerChanged") : $t("examSharing.resync.headerUnchanged")}</p>
          </section>
          <h3 class="m-0 text-base font-semibold">{$t("examSharing.resync.exercises")}</h3>
        {/if}
      {:else}
        <p class="m-0">{$t(text.intro)}</p>
        {#if locallyModified}
          <Alert severity="warning">{$t(text.locallyModified)}</Alert>
        {/if}
        {#if !sections.some((s) => s.choice === "take")}
          <Alert severity="info">{$t("exercises.sharing.resyncModal.nothing")}</Alert>
        {/if}
      {/if}
      <!-- An exam whose original is gone has nothing to choose from. -->
      {#if !isExam || (exam && exam.sourceEmail !== null)}
        {#each sections as s (s.key)}
          <section class="flex flex-col gap-2 rounded-md border border-line p-3">
            <div class="flex flex-wrap items-center gap-2">
              {#if s.choice === "take"}
                <Checkbox bind:checked={chosen[s.key]} label={s.label} />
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
              <Checkbox bind:checked={chosen[s.key]} label={$t("examSharing.resync.takeRemoved")} />
            {:else if s.choice === "take" && chosen[s.key]}
              <MergeEditor
                mine={s.mine}
                theirs={s.theirs}
                bind:value={merged[s.key]}
                mineLabel={$t("exercises.sharing.resyncModal.own")}
                theirsLabel={$t(text.source)}
              />
            {/if}
          </section>
        {/each}
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    {#if isExam}
      <Button loading={busy} disabled={!exam || exam.sourceEmail === null || exam.blocked} onClick={apply}>{$t("examSharing.resync.submit")}</Button>
    {:else}
      <Button loading={busy} disabled={!preview || selectedCount === 0} onClick={apply}>
        {$t("exercises.sharing.resyncModal.applySelected", { count: selectedCount })}
      </Button>
    {/if}
  {/snippet}
</Modal>
