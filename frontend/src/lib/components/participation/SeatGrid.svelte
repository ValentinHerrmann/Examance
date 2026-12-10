<script lang="ts">
  /** The editable seating grid (issue #389): in `tables` mode a tap toggles a table cell (`RoomForm`), in `seats` mode only tables are tappable and show who sits there (`SeatingEditor`); in `source` mode nothing is tappable and `seat` renders each seated student (the group editor's drag source, #430). */
  import type { Snippet } from "svelte";
  import { faChair } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Icon, TableScroller } from "#lib/components/ui";
  import { cellKey, gridCells, tableIndex, type Geometry, type SeatNames, type Seats } from "#lib/participation/seating";
  import { fitLabel } from "#lib/utils/fitLabel";
  import { seatLabels } from "#lib/utils/studentQr";
  import FrontMarker from "./FrontMarker.svelte";
  import { edgeClass, gridStyle } from "./seatGrid";

  interface Props {
    grid: Geometry;
    mode: "tables" | "seats" | "source";
    label: string;
    seats?: Seats;
    /** Student names by id (seats mode). */
    names?: ReadonlyMap<string, string>;
    /** Nicknames by student id, shown instead of the name. */
    seatNames?: SeatNames;
    /** The cell whose student is picked up, highlighted. */
    pickedCell?: string | null;
    onTap?: (c: number, r: number) => void;
    /** A seated student's content in `source` mode, by student id and cell. */
    seat?: Snippet<[string, string]>;
    class?: string;
  }

  let { grid, mode, label, seats = {}, names = new Map(), seatNames, pickedCell = null, onTap, seat, class: className = "" }: Props = $props();

  let tables = $derived(tableIndex(grid.cells));
  let cells = $derived(gridCells(grid));
  let classmates = $derived([...names.values()]);

  function cellLabel(c: number, r: number): string {
    const position = $t("participation.editor.cell", { row: r + 1, col: c + 1 });
    const id = seats[cellKey(c, r)];
    return id ? `${position}, ${names.get(id) ?? ""}` : position;
  }
</script>

<TableScroller {label} class={className}>
  <!-- A definite width: seated names truncate instead of widening the grid past the screen; `source` always fits its box and shrinks its seats. -->
  <div class="flex flex-col gap-2 p-1" style="width: {mode === 'source' ? '100%' : `max(100%, ${grid.cols * 2.75 + 0.5}rem)`}">
    {#if grid.front === "top"}<FrontMarker />{/if}
    <div class="grid" style={gridStyle(grid.cols, mode === "source" ? "0px" : "2.75rem")}>
      {#each cells as { c, r } (cellKey(c, r))}
        {@const cell = cellKey(c, r)}
        {@const isTable = tables.has(cell)}
        {@const sid = isTable ? seats[cell] : undefined}
        {#if mode === "source"}
          <div class="@container flex min-h-10 min-w-0 items-center justify-center p-0.5 {isTable ? `border-line-strong bg-primary/15 ${edgeClass(tables, c, r)}` : ''}">
            {#if sid && seat}{@render seat(sid, cell)}{:else if isTable}<Icon icon={faChair} class="text-muted" />{/if}
          </div>
        {:else}
        <button
          type="button"
          class="flex min-h-12 min-w-0 cursor-pointer items-center justify-center p-1 text-xs select-none {isTable ? `border-line-strong bg-primary/15 ${edgeClass(tables, c, r)}` : 'border border-dashed border-line bg-transparent hover:bg-surface-inset'} {sid && cell === pickedCell ? 'ring-2 ring-focus' : ''}"
          aria-label={cellLabel(c, r)}
          aria-pressed={mode === "tables" ? isTable : undefined}
          disabled={mode === "seats" && !isTable}
          onclick={() => onTap?.(c, r)}
        >
          {#if sid}<span class="max-w-full truncate font-medium" use:fitLabel={seatLabels(names.get(sid) ?? "", classmates, seatNames?.[sid])}></span>
          {:else if isTable}<Icon icon={faChair} class="text-muted" />{/if}
        </button>
        {/if}
      {/each}
    </div>
    {#if grid.front === "bottom"}<FrontMarker />{/if}
  </div>
</TableScroller>
