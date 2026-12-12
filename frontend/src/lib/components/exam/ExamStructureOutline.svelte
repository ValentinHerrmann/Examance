<script lang="ts">
  import { compareStructures, type ExamStructureView, type OutlineEntry, type OutlineExercise, type OutlineMark } from "#lib/exam/examStructure";
  import { formatPoints } from "#lib/grading/omrOverlay";
  import { t } from "#lib/i18n";
  import { Badge } from "#lib/components/ui";

  /** Order, versions, MC blocks and page breaks of two exams side by side, per version (issue #251): moved, added, removed and changed items are tinted and marked. */
  interface Props {
    current: ExamStructureView;
    proposed: ExamStructureView;
    currentLabel: string;
    proposedLabel: string;
  }

  let { current, proposed, currentLabel, proposedLabel }: Props = $props();

  let rows = $derived(compareStructures(current, proposed));

  const markSeverity = { moved: "warning", added: "success", removed: "danger" } as const;
  const markKey = { moved: "examSharing.merge.markMoved", added: "examSharing.merge.markAdded", removed: "examSharing.merge.markRemoved" } as const;
  const tint: Record<OutlineMark, string> = { same: "", moved: "bg-warning/10", added: "bg-success/10", removed: "bg-danger/10" };

  /** Same-named exercises are told apart by variant, version and points. */
  function details(e: OutlineExercise): string[] {
    const out: string[] = [];
    if (e.variant) out.push($t("examSharing.merge.metaVariant", { variant: e.variant }));
    if (e.version != null) out.push($t("examSharing.merge.metaVersion", { version: e.version }));
    if (e.points != null) out.push($t("examSharing.merge.metaPoints", { points: formatPoints(e.points) }));
    return out;
  }

  function rowTint(entry: OutlineEntry): string {
    if (entry.mark !== "same") return tint[entry.mark];
    return entry.exercise?.changed || entry.members?.some((m) => m.changed) ? "bg-info/10" : "";
  }
</script>

{#snippet exerciseLine(e: OutlineExercise, label: string)}
  <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
    <span class="min-w-0 break-words">{label}</span>
    {#each details(e) as d (d)}<span class="text-xs text-muted">{d}</span>{/each}
    {#if e.changed}<Badge severity="info">{$t("examSharing.merge.markChanged")}</Badge>{/if}
  </span>
{/snippet}

{#snippet column(entries: OutlineEntry[] | null)}
  {#if entries === null}
    <p class="m-0 text-sm text-muted italic">{$t("examSharing.merge.noVersion")}</p>
  {:else if entries.length === 0}
    <p class="m-0 text-sm text-muted">{$t("examSharing.merge.empty")}</p>
  {:else}
    <ol class="m-0 flex list-none flex-col gap-0.5 p-0 text-sm">
      {#each entries as entry (entry.id)}
        {#if entry.breakBefore}
          <li class="border-t border-dashed border-line-strong pt-0.5 text-xs text-muted" aria-label={$t("examSharing.merge.pageBreak")}>{$t("examSharing.merge.pageBreak")}</li>
        {/if}
        <li class="flex min-w-0 flex-col gap-0.5 rounded px-1.5 py-0.5 {rowTint(entry)} {entry.mark === 'removed' ? 'text-muted line-through' : 'text-content'}">
          {#if entry.exercise}
            <span class="flex min-w-0 flex-wrap items-center gap-1">
              {@render exerciseLine(entry.exercise, entry.label)}
              {#if entry.mark !== "same"}<Badge severity={markSeverity[entry.mark]}>{$t(markKey[entry.mark])}</Badge>{/if}
            </span>
          {:else}
            <span class="flex min-w-0 flex-wrap items-center gap-1">
              <span class="min-w-0 font-semibold break-words">{entry.label || $t("examSharing.merge.mcBlock")}</span>
              {#if entry.mark !== "same"}<Badge severity={markSeverity[entry.mark]}>{$t(markKey[entry.mark])}</Badge>{/if}
            </span>
            <ul class="m-0 ml-1 flex list-none flex-col gap-0.5 border-l-2 border-line-strong py-0.5 pl-2">
              {#each entry.members ?? [] as m (m.key)}<li class="min-w-0">{@render exerciseLine(m, m.name)}</li>{/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
{/snippet}

<div class="flex flex-col gap-3">
  {#each rows as row (row.label)}
    <div class="flex flex-col gap-1">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm font-semibold text-content">{$t("examSharing.merge.version", { label: row.label })}</span>
        {#if !row.current}<Badge severity="success">{$t("examSharing.merge.versionAdded")}</Badge>{/if}
        {#if !row.proposed}<Badge severity="danger">{$t("examSharing.merge.versionRemoved")}</Badge>{/if}
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div class="min-w-0 rounded-md bg-surface-sunken p-2">
          <p class="m-0 mb-1 text-xs font-semibold text-muted">{currentLabel}</p>
          {@render column(row.current)}
        </div>
        <div class="min-w-0 rounded-md bg-surface-sunken p-2">
          <p class="m-0 mb-1 text-xs font-semibold text-muted">{proposedLabel}</p>
          {@render column(row.proposed)}
        </div>
      </div>
    </div>
  {/each}
</div>
