<script lang="ts">
  /** The class as its seating plan (issue #389): today's seats on the plan's tables (touching cells drawn as one table), the board on its side; a tap on a seat opens the student's quick sheet, the seat shows the count and the newest marks. Wide plans scale down as a whole to fit the width, never scroll sideways. Empty outer rows and columns are left out. A student seated twice shows at both seats. */
  import { faChair } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, EmptyState, TableScroller } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import type { StudentStats } from "#lib/participation/notes";
  import { cellKey, effectiveSeats, tableIndex, usedCells } from "#lib/participation/seating";
  import { seatLabel } from "#lib/utils/studentQr";
  import FrontMarker from "./FrontMarker.svelte";
  import MarkChips from "./MarkChips.svelte";
  import { edgeClass, gridStyle } from "./seatGrid";

  interface Props {
    plan: SeatingPlan | undefined;
    members: readonly CourseMember[];
    statsOf: (studentId: string) => StudentStats;
    readonly: boolean;
    padded?: boolean;
    onOpen: (studentId: string) => void;
    /** Opens the seating editor (empty state). */
    onEdit: () => void;
  }

  let { plan, members, statsOf, readonly, padded = false, onOpen, onEdit }: Props = $props();

  /** Re-read when the page comes back, so a one-day change left open overnight reverts. */
  let day = $state(today());
  let seats = $derived(plan ? effectiveSeats(plan, day) : {});
  let tableOf = $derived(tableIndex(plan?.cells ?? []));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let classmates = $derived([...names.values()]);
  let used = $derived(usedCells(plan));
  /** Seat width in rem before scaling; the plan shrinks as a whole (CSS zoom keeps taps on the right seat) instead of scrolling sideways. The plan always gets a definite width, so long names or many marks never widen a seat past it. */
  const SEAT_REM = 4;
  let width = $state(0);
  const rootRem = (): number => (typeof document === "undefined" ? 16 : Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  let natural = $derived(used.cols * SEAT_REM * rootRem() + 8);
  let scale = $derived(width > 0 && natural > width ? width / natural : 1);
</script>

<svelte:document onvisibilitychange={() => (day = today())} />

{#if !plan || !used.cells.length}
  <EmptyState title={plan ? $t("participation.seating.noTablesTitle") : $t("participation.seating.emptyTitle")} description={plan ? $t("participation.seating.noTablesBody") : $t("participation.seating.emptyBody")}>
    {#snippet actions()}
      {#if !readonly}<Button icon={faChair} onClick={onEdit}>{plan ? $t("participation.seatingPlans") : $t("participation.seating.edit")}</Button>{/if}
    {/snippet}
  </EmptyState>
{:else}
  <div bind:clientWidth={width}>
    <TableScroller label={plan.name} class={padded ? "pb-24" : ""}>
      <div class="flex flex-col gap-2 p-1 {scale < 1 ? '' : 'w-full'}" style={scale < 1 ? `zoom: ${scale}; width: ${natural}px` : undefined}>
        {#if plan.front === "top"}<FrontMarker />{/if}
        <div class="grid" style={gridStyle(used.cols, `${SEAT_REM}rem`)}>
          {#each used.cells as { c, r } (cellKey(c, r))}
            {@const key = cellKey(c, r)}
            {@const studentId = tableOf.has(key) ? seats[key] : undefined}
            {@const name = studentId ? names.get(studentId) : undefined}
            {#if !tableOf.has(key)}
              <div class="min-h-14"></div>
            {:else if studentId && name !== undefined}
              {@const stats = statsOf(studentId)}
              <div class="min-h-14 min-w-0 overflow-hidden border-line-strong bg-surface-raised p-0.5 {edgeClass(tableOf, c, r)}">
                <button
                  type="button"
                  class="flex h-full w-full min-w-0 cursor-pointer touch-manipulation flex-col items-center justify-center gap-0.5 rounded-md border-0 bg-transparent px-0.5 py-1 text-content select-none hover:bg-surface-inset disabled:cursor-default disabled:hover:bg-transparent"
                  aria-label="{name}, {$t('participation.count', { count: stats.count })}{stats.marks.length ? `, ${stats.marks.join(' ')}` : ''}{stats.commented ? `, ${$t('participation.commented')}` : ''}"
                  disabled={readonly}
                  onclick={() => onOpen(studentId)}
                >
                  <span class="max-w-full truncate text-sm font-medium">{seatLabel(name, classmates)}</span>
                  <Badge severity={stats.suggestion?.belowMin ? "warning" : "secondary"} size="xs" class="tabular-nums">{stats.count}</Badge>
                  <MarkChips marks={stats.marks} commented={stats.commented} max={3} class="max-w-full justify-center" />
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
  </div>
{/if}
