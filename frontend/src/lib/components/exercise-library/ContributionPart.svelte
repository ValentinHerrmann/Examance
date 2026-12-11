<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ContributionDetail } from "#lib/api/exerciseContributions";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Checkbox } from "#lib/components/ui";
  import ContributionKindBadge from "./ContributionKindBadge.svelte";
  import MergeEditor from "./MergeEditor.svelte";

  /** One proposed exercise under review: name and kind, stale or target-gone warning, the merge against the author's current row, and its files. The whole exercise proposal (issue #65) or one part of an exam proposal (issue #251). */
  interface Props {
    part: ContributionDetail;
    context?: "exercise" | "exam";
    /** The merged LaTeX that is accepted; starts as the proposal. */
    value?: string;
    /** Exam parts: a take-or-leave box on the name; unticked hides the merge. */
    selectable?: boolean;
    checked?: boolean;
    /** False once decided: only name and kind. */
    editable?: boolean;
    /** Under the merge editor (the exercise kind's new variant name). */
    children?: Snippet;
  }

  let { part, context = "exercise", value = $bindable(""), selectable = false, checked = $bindable(true), editable = true, children }: Props = $props();

  /** A new variant or exercise, or a version whose row is gone: nothing to merge against. */
  let asNew = $derived(part.kind !== "version" || part.targetGone);
  let name = $derived(part.exerciseName || $t("exercises.untitled"));

  const fileSeverity = { added: "success", removed: "danger", changed: "warning", unchanged: "secondary" } as const;
  const fileKey = {
    added: "exercises.contributions.fileAdded",
    removed: "exercises.contributions.fileRemoved",
    changed: "exercises.contributions.fileChanged",
    unchanged: "exercises.contributions.fileUnchanged",
  } as const;
  const goneKey = { exercise: "exercises.contributions.targetGone", exam: "examSharing.proposals.partTargetGone" } as const;
</script>

<div class="flex min-w-0 flex-col gap-3">
  <div class="flex flex-wrap items-center gap-2">
    {#if selectable && editable}
      <Checkbox bind:checked label={name} />
    {:else}
      <span class="font-semibold text-content">{name}</span>
    {/if}
    <ContributionKindBadge kind={part.kind} />
    {#if part.variantKey}
      <Badge>{$t("exercises.sharing.resyncModal.variant", { key: part.variantKey })}</Badge>
    {/if}
  </div>
  {#if editable && (!selectable || checked)}
    {#if part.targetGone}
      <Alert severity="warning">{$t(goneKey[context])}</Alert>
    {:else if part.stale}
      <Alert severity="warning">{$t("exercises.contributions.stale")}</Alert>
    {/if}
    <MergeEditor
      mine={asNew ? "" : (part.base?.latexBody ?? "")}
      theirs={part.latexBody ?? ""}
      bind:value
      mineLabel={$t("exercises.contributions.currentVersion")}
      theirsLabel={$t("exercises.contributions.proposal")}
    />
    {@render children?.()}
    {#if part.files.length > 0}
      <div class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-muted">{$t("exercises.contributions.files")}</span>
        <ul class="m-0 flex list-none flex-wrap gap-2 p-0">
          {#each part.files as f (f.filename)}
            <li class="flex items-center gap-1 text-sm text-content">
              <span class="font-mono">{f.filename}</span>
              <Badge severity={fileSeverity[f.change]}>{$t(fileKey[f.change])}</Badge>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}
</div>
