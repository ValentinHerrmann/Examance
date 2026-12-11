<script lang="ts" module>
  import type { ExamHeaderChange } from "#lib/exam/examHeaderDiff";

  /** One proposable exercise: an own row against the original's (empty for an added one). */
  export interface ContributeRow {
    /** The own exercise id that is sent. */
    id: string;
    label: string;
    kind: "version" | "variant" | "group";
    original: string;
    mine: string;
  }

  /** The exam kind's content (issue #251): the header row and the proposable exercises. */
  export interface ExamContributeView {
    title: string;
    /** Title, header, layout or structure differ from the original. */
    header: boolean;
    headerChanges: ExamHeaderChange[];
    rows: ContributeRow[];
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import type { ResyncPreview, ResyncVariant } from "#lib/api/exerciseSharing";
  import { t } from "#lib/i18n";
  import { resyncVariantLabel } from "#lib/exercise-library/groupExercises";
  import { Alert, Button, Checkbox, Modal, Spinner, Textarea } from "#lib/components/ui";
  import ContributionKindBadge from "./ContributionKindBadge.svelte";
  import ExamHeaderChanges from "#lib/components/exam/ExamHeaderChanges.svelte";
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
    /** `header`: the exam's title/header/layout row (always false for exercises). */
    onSubmit: (exerciseIds: string[], message: string, header: boolean) => void;
    onClose: () => void;
  }

  let { open = false, kind = "exercise", preview = null, exam = null, email = "", busy = false, error = "", onRetry, onSubmit, onClose }: Props = $props();

  let chosen: Record<string, boolean> = $state({});
  let header = $state(false);
  let message = $state("");

  /** Changed in the copy (proposed as a new version) or added to it (proposed as a new variant). */
  function contributable(v: ResyncVariant): boolean {
    if (!v.own) return false;
    return v.kind === "local" || (!!v.source && v.locallyModified && (v.kind === "changed" || v.kind === "unchanged"));
  }

  const exerciseRow = (v: ResyncVariant): ContributeRow => ({
    id: v.own!.id,
    label: resyncVariantLabel(v, "own"),
    kind: v.kind === "local" ? "variant" : "version",
    original: v.source?.latexBody ?? "",
    mine: v.own?.latexBody ?? "",
  });

  let isExam = $derived(kind === "exam");
  let loaded = $derived(isExam ? !!exam : !!preview);
  let rows = $derived(isExam ? (exam?.rows ?? []) : (preview?.variants.filter(contributable).map(exerciseRow) ?? []));
  let selectedIds = $derived(rows.filter((r) => chosen[r.id]).map((r) => r.id));
  let headerOffered = $derived(isExam && !!exam?.header);
  let anything = $derived(rows.length > 0 || headerOffered);

  function resetBuffers(list: ContributeRow[], view: ExamContributeView | null) {
    chosen = Object.fromEntries(list.map((r) => [r.id, true]));
    header = !!view?.header;
    message = "";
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

<Modal {open} size="large" title={$t("exercises.contributions.contributeModal.title")} {onClose} {error} errorActions={!loaded && onRetry ? retry : undefined}>
  {#if !loaded && !error}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner /> {$t("exercises.sharing.resyncModal.loading")}</div>
  {:else if loaded}
    <div class="flex flex-col gap-3">
      {#if isExam && exam}<p class="m-0 font-semibold text-content">{exam.title}</p>{/if}
      <p class="m-0 text-content">{isExam ? $t("examSharing.proposals.contributeIntro") : $t("exercises.contributions.contributeModal.intro")}</p>
      <Alert severity="warning">{$t("exercises.contributions.contributeModal.email", { email })}</Alert>
      {#if !anything}
        <Alert severity="info">{$t("exercises.contributions.contributeModal.nothing")}</Alert>
      {/if}
      {#if headerOffered && exam}
        <section class="flex flex-col gap-1 rounded-md border border-line p-3">
          <Checkbox bind:checked={header} label={$t("examSharing.proposals.header")} />
          <p class="m-0 text-sm text-muted">{$t("examSharing.proposals.headerNote")}</p>
          <ExamHeaderChanges changes={exam.headerChanges} fromLabel={$t("exercises.contributions.original")} toLabel={$t("exercises.contributions.yourCopy")} />
        </section>
      {/if}
      {#each rows as r (r.id)}
        <section class="rounded-md border border-line p-3">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <Checkbox bind:checked={chosen[r.id]} label={r.label} />
            <ContributionKindBadge kind={r.kind} />
          </div>
          <LatexSideBySideDiff
            left={r.original}
            right={r.mine}
            leftLabel={$t("exercises.contributions.original")}
            rightLabel={$t("exercises.contributions.yourCopy")}
          />
        </section>
      {/each}
      {#if anything}
        <label class="flex flex-col gap-1 text-sm text-muted">
          {$t("exercises.contributions.contributeModal.message")}
          <Textarea bind:value={message} rows={3} maxlength={1000} />
        </label>
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={selectedIds.length === 0 && !(headerOffered && header)} onClick={() => onSubmit(selectedIds, message, headerOffered && header)}>
      {$t("exercises.contributions.contributeModal.submit")}
    </Button>
  {/snippet}
</Modal>
