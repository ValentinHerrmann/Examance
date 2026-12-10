<script lang="ts">
  /** The class as its seating plan (issue #389): today's seats on the plan's tables (touching cells drawn as one table), the board on its side; a tap on a seat opens the student's quick sheet, the seat shows the count and the newest marks. Wide plans scale down as a whole to fit the width, never scroll sideways; with `fit="screen"` the plan scales up or down to fill its box (width and height). Empty outer rows and columns are left out. A student seated twice shows at both seats. */
  import { faChair } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, EmptyState, TableScroller } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import type { StudentStats } from "#lib/participation/notes";
  import { cellKey, effectiveSeats, tableIndex, usedCells } from "#lib/participation/seating";
  import { fitLabel } from "#lib/utils/fitLabel";
  import { seatLabels } from "#lib/utils/studentQr";
  import FrontMarker from "./FrontMarker.svelte";
  import MarkChips from "./MarkChips.svelte";
  import { edgeClass, gridStyle } from "./seatGrid";

  interface Props {
    plan: SeatingPlan | undefined;
    /** Nicknames by student id (the course's `seatNames`), shown instead of the name. */
    seatNames?: Record<string, string>;
    members: readonly CourseMember[];
    /** Participation figures per seat; absent on the plain seating tab (issue #219), where seats only show names. */
    statsOf?: (studentId: string) => StudentStats;
    readonly: boolean;
    padded?: boolean;
    onOpen?: (studentId: string) => void;
    /** Opens the seating editor (empty state). */
    onEdit: () => void;
    /** `screen` also shrinks the plan to its box's height (the fullscreen view, which fills its parent and never scrolls). */
    fit?: "width" | "screen";
  }

  let { plan, seatNames, members, statsOf, readonly, padded = false, onOpen, onEdit, fit = "width" }: Props = $props();

  /** Re-read when the page comes back, so a one-day change left open overnight reverts. */
  let day = $state(today());
  let seats = $derived(plan ? effectiveSeats(plan, day) : {});
  let tableOf = $derived(tableIndex(plan?.cells ?? []));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let classmates = $derived([...names.values()]);
  let used = $derived(usedCells(plan));
  let emptyBody = $derived(statsOf ? $t("participation.seating.emptyBody") : $t("participation.seating.emptyBodyPlain"));
  /** Seat width in rem before scaling; the plan shrinks as a whole (CSS zoom keeps taps on the right seat) instead of scrolling sideways. The plan always gets a definite width, so long names or many marks never widen a seat past it. */
  const SEAT_REM = 4;
  /** Room left free beside the scaled plan, so subpixel rounding never makes it scroll by a pixel. */
  const SLACK_PX = 2;
  /** Browsers without CSS zoom (Firefox before 126) scale with a transform instead and get the scaled height set by hand. */
  const zoomable = typeof CSS === "undefined" || CSS.supports("zoom", "0.5");
  let width = $state(0);
  /** One seat in px, measured, so a changed text size moves it. */
  let seatPx = $state(0);
  let innerHeight = $state(0);
  let height = $state(0);
  /** The plan's unscaled height (its drawn height divided by the zoom it was drawn at). */
  let naturalHeight = $state(0);
  /** Columns plus the plan's `p-1` padding (0.5 rem in all), at the base seat width. */
  let base = $derived(seatPx * (used.cols + 0.5 / SEAT_REM));
  /** How far the fullscreen plan may grow, so a small room gets bigger seats without turning into a poster. */
  const MAX_SCALE = 2;
  let screen = $derived(fit === "screen");
  /** How much wider than the base a fullscreen seat may get, so longer names fit where the screen is wider than the plan. */
  const MAX_STRETCH = 2.5;
  let widthScale = $derived(width > 0 && seatPx > 0 && (screen || base > width - SLACK_PX) ? (width - SLACK_PX) / base : 1);
  let heightScale = $derived(screen && height > 0 && naturalHeight > 0 ? (height - SLACK_PX) / naturalHeight : 1);
  /** Fullscreen also grows a small room to fill the screen; elsewhere the plan only shrinks. */
  let scale = $derived(screen ? Math.min(widthScale, heightScale, MAX_SCALE) : Math.min(widthScale, 1));
  /** Fullscreen width the scale leaves unused goes into wider seats (the height stays). */
  let stretch = $derived(screen && scale > 0 ? Math.min(Math.max(widthScale / scale, 1), MAX_STRETCH) : 1);
  let natural = $derived(base * stretch);

  /** Measured a frame later and only on a real change, so the new scale never re-triggers the observer in the same frame. */
  function measureHeight(node: HTMLElement) {
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // The drawn width against the known layout width gives the zoom the browser really applied, whatever it reports zoom in.
        const rect = node.getBoundingClientRect();
        const applied = scale !== 1 && natural > 0 ? rect.width / natural : 1;
        const next = applied > 0 ? rect.height / applied : 0;
        if (Math.abs(next - naturalHeight) > 0.5) naturalHeight = next;
      });
    });
    observer.observe(node);
    return {
      destroy: () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
      },
    };
  }
  const scaling = (s: number): string => (zoomable ? `zoom: ${s}` : `transform: scale(${s}); transform-origin: 0 0`);
  /** Fullscreen centres the plan in a box it never overflows; the inline view leaves room for the Undo notice. */
  let scrollerClass = $derived.by(() => {
    if (screen) return "flex h-full justify-center";
    return padded ? "pb-24" : "";
  });
  let planStyle = $derived(scale !== 1 ? scaling(scale) + `; width: ${natural}px` : undefined);
</script>

<svelte:document onvisibilitychange={() => (day = today())} />

{#if !plan || !used.cells.length}
  <EmptyState title={plan ? $t("participation.seating.noTablesTitle") : $t("participation.seating.emptyTitle")} description={plan ? $t("participation.seating.noTablesBody") : emptyBody}>
    {#snippet actions()}
      {#if !readonly}<Button icon={faChair} onClick={onEdit}>{plan ? $t("participation.seatingPlans") : $t("participation.seating.edit")}</Button>{/if}
    {/snippet}
  </EmptyState>
{:else}
  <div class="relative {screen ? 'h-full overflow-hidden' : ''}" bind:clientWidth={width} bind:clientHeight={height}>
    <div class="invisible absolute top-0 h-0" style="width: {SEAT_REM}rem" aria-hidden="true" bind:clientWidth={seatPx}></div>
    <TableScroller label={plan.name} class={scrollerClass}>
      <div style={scale !== 1 && !zoomable ? `height: ${innerHeight * scale}px; width: ${natural * scale}px; overflow: hidden` : undefined} class={screen && scale === 1 ? "w-full" : ""}>
        <div class="flex flex-col gap-2 p-1 {scale !== 1 ? '' : 'w-full'}" style={planStyle} bind:offsetHeight={innerHeight} use:measureHeight>
          {#if plan.front === "top"}<FrontMarker />{/if}
          <div class="grid" style={gridStyle(used.cols, `${SEAT_REM * stretch}rem`)}>
            {#each used.cells as { c, r } (cellKey(c, r))}
              {@const key = cellKey(c, r)}
              {@const studentId = tableOf.has(key) ? seats[key] : undefined}
              {@const name = studentId ? names.get(studentId) : undefined}
              {#if !tableOf.has(key)}
                <div class="min-h-14"></div>
              {:else if studentId && name !== undefined && statsOf}
                {@const stats = statsOf(studentId)}
                <div class="min-h-14 min-w-0 overflow-hidden border-line-strong bg-surface-raised p-0.5 {edgeClass(tableOf, c, r)}">
                  <button
                    type="button"
                    class="flex h-full w-full min-w-0 cursor-pointer touch-manipulation flex-col items-center justify-center gap-0.5 rounded-md border-0 bg-transparent px-0.5 py-1 text-content select-none hover:bg-surface-inset disabled:cursor-default disabled:hover:bg-transparent"
                    aria-label="{name}, {$t('participation.count', { count: stats.count })}{stats.marks.length ? `, ${stats.marks.join(' ')}` : ''}{stats.commented ? `, ${$t('participation.commented')}` : ''}"
                    disabled={readonly || !onOpen}
                    onclick={() => onOpen?.(studentId)}
                  >
                    <span class="max-w-full truncate text-sm font-medium" use:fitLabel={seatLabels(name, classmates, seatNames?.[studentId])}></span>
                    <Badge severity={stats.suggestion?.belowMin ? "warning" : "secondary"} size="xs" class="tabular-nums">{stats.count}</Badge>
                    <MarkChips marks={stats.marks} commented={stats.commented} max={3} class="max-w-full flex-wrap justify-center" />
                  </button>
                </div>
              {:else if studentId && name !== undefined}
                <div class="flex min-h-14 min-w-0 items-center justify-center overflow-hidden border-line-strong bg-surface-raised px-1 py-1 {edgeClass(tableOf, c, r)}">
                  <span class="max-w-full truncate text-sm font-medium" use:fitLabel={seatLabels(name, classmates, seatNames?.[studentId])}></span>
                </div>
              {:else}
                <div class="min-h-14 border-line-strong bg-surface-raised {edgeClass(tableOf, c, r)}" aria-hidden="true"></div>
              {/if}
            {/each}
          </div>
          {#if plan.front === "bottom"}<FrontMarker />{/if}
        </div>
      </div>
    </TableScroller>
  </div>
{/if}
