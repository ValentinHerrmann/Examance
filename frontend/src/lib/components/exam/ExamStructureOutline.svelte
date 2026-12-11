<script lang="ts">
  import { compareStructures, type ExamStructureView, type OutlineEntry, type OutlineMark } from "#lib/exam/examStructure";
  import { t } from "#lib/i18n";
  import { Badge } from "#lib/components/ui";

  /** Order, versions, MC blocks and page breaks of two exams side by side, per version (issue #251): moved, added and removed items are marked. */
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
</script>

{#snippet badge(mark: OutlineMark)}
  {#if mark !== "same"}<Badge severity={markSeverity[mark]}>{$t(markKey[mark])}</Badge>{/if}
{/snippet}

{#snippet column(entries: OutlineEntry[] | null)}
  {#if entries === null}
    <p class="m-0 text-sm text-muted italic">{$t("examSharing.merge.noVersion")}</p>
  {:else if entries.length === 0}
    <p class="m-0 text-sm text-muted">{$t("examSharing.merge.empty")}</p>
  {:else}
    <ol class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
      {#each entries as entry (entry.id)}
        {#if entry.breakBefore}
          <li class="border-t border-dashed border-line-strong pt-0.5 text-xs text-muted" aria-label={$t("examSharing.merge.pageBreak")}>{$t("examSharing.merge.pageBreak")}</li>
        {/if}
        <li class="flex min-w-0 flex-col gap-0.5 {entry.mark === 'removed' ? 'text-muted line-through' : 'text-content'}">
          <span class="flex min-w-0 flex-wrap items-center gap-1">
            <span class="min-w-0 break-words {entry.members ? 'font-semibold' : ''}">{entry.label || $t("examSharing.merge.mcBlock")}</span>
            {@render badge(entry.mark)}
          </span>
          {#if entry.members}
            <ul class="m-0 ml-1 flex list-none flex-col gap-0.5 border-l-2 border-line-strong py-0.5 pl-2">
              {#each entry.members as name, i (i)}<li class="min-w-0 break-words">{name}</li>{/each}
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
