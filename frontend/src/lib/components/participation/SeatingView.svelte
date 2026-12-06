<script lang="ts">
  /** The class as its seating plan (issue #389): today's seats on the plan's tables (touching cells drawn as one table), the board on its side; a tap on a seat logs the current stamp, a long-press opens the comment sheet. A student seated twice shows at both seats. */
  import { faChair } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, EmptyState, TableScroller } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import type { StudentStats } from "#lib/participation/notes";
  import { cellKey, effectiveSeats, gridCells, tableIndex } from "#lib/participation/seating";
  import { longPress } from "#lib/utils/longPress";
  import { seatLabel } from "#lib/utils/studentQr";
  import FrontMarker from "./FrontMarker.svelte";
  import { edgeClass, gridStyle } from "./seatGrid";

  interface Props {
    plan: SeatingPlan | undefined;
    members: readonly CourseMember[];
    statsOf: (studentId: string) => StudentStats;
    readonly: boolean;
    padded?: boolean;
    onStamp: (studentId: string) => void;
    onComment: (studentId: string) => void;
    /** Opens the seating editor (empty state). */
    onEdit: () => void;
  }

  let { plan, members, statsOf, readonly, padded = false, onStamp, onComment, onEdit }: Props = $props();

  /** Re-read when the page comes back, so a one-day change left open overnight reverts. */
  let day = $state(today());
  let seats = $derived(plan ? effectiveSeats(plan, day) : {});
  let tableOf = $derived(tableIndex(plan?.cells ?? []));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let classmates = $derived([...names.values()]);
  let cells = $derived(gridCells(plan));
</script>

<svelte:document onvisibilitychange={() => (day = today())} />

{#if !plan}
  <EmptyState title={$t("participation.seating.emptyTitle")} description={$t("participation.seating.emptyBody")}>
    {#snippet actions()}
      {#if !readonly}<Button icon={faChair} onClick={onEdit}>{$t("participation.seating.edit")}</Button>{/if}
    {/snippet}
  </EmptyState>
{:else}
  <TableScroller label={plan.name} class={padded ? "pb-24" : ""}>
    <div class="flex w-max min-w-full flex-col gap-2 p-1">
      {#if plan.front === "top"}<FrontMarker />{/if}
      <div class="grid" style={gridStyle(plan.cols)}>
        {#each cells as { c, r } (cellKey(c, r))}
          {@const key = cellKey(c, r)}
          {@const studentId = tableOf.has(key) ? seats[key] : undefined}
          {@const name = studentId ? names.get(studentId) : undefined}
          {#if !tableOf.has(key)}
            <div class="min-h-14"></div>
          {:else if studentId && name !== undefined}
            {@const stats = statsOf(studentId)}
            <div class="min-h-14 border-line-strong bg-surface-raised p-0.5 {edgeClass(tableOf, c, r)}">
              <button
                type="button"
                class="flex h-full w-full min-w-0 cursor-pointer touch-manipulation flex-col items-center justify-center gap-0.5 rounded-md border-0 bg-transparent px-1 py-1 text-content select-none [-webkit-touch-callout:none] hover:bg-surface-inset disabled:cursor-default disabled:hover:bg-transparent"
                aria-label="{name}, {$t('participation.count', { count: stats.count })}"
                disabled={readonly}
                use:longPress={{ onLongPress: () => !readonly && onComment(studentId) }}
                onclick={() => onStamp(studentId)}
              >
                <span class="max-w-full truncate text-sm font-medium">{seatLabel(name, classmates)}</span>
                <Badge severity={stats.suggestion?.belowMin ? "warning" : "secondary"} size="xs" class="tabular-nums">{stats.count}</Badge>
              </button>
            </div>
          {:else}
            <div class="min-h-14 border-line-strong bg-surface-raised {edgeClass(tableOf, c, r)}" aria-hidden="true"></div>
          {/if}
        {/each}
      </div>
      {#if plan.front === "bottom"}<FrontMarker />{/if}
    </div>
  </TableScroller>
{/if}
