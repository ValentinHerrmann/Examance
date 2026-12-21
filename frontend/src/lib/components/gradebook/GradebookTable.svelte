<script lang="ts">
  /** The course's grade table on wider screens (issue #375, docs/dev/gradebook.md "Visualisation"): students down; the year's grades across by date with a dashed edge where a term starts and the row's development as the cells' fill; then each term's averages and report grade (collapsible, remembered per course in this browser), the year average, opened with the year's report grade and the development sparkline. Fixed widths for every column but the grade columns, which share the rest equally. The class average is the first row. The table scrolls inside a box that fills the screen, the legend at its bottom. A tap on a cell edits it in place (`GradeCellEditor`). */
  import { untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Icon, TableScroller } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import { atRisk, classSeries, fillSegments, studentSeries, timeline } from "#lib/gradebook/insights";
  import { GRADE_COLUMN_MIN, classHeadlineFor, columnWidths, defaultOpen, describeCell, openStorageKey, parseOpen, valueFormatter, type GradebookRow, type GradebookView } from "#lib/gradebook/gradebookView";
  import { safeLocalStorage } from "#lib/utils/storage";
  import GradebookHead from "./GradebookHead.svelte";
  import GradebookClassRow from "./GradebookClassRow.svelte";
  import GradebookRowSummary from "./GradebookRowSummary.svelte";
  import GradeCellFill from "./GradeCellFill.svelte";
  import GradeItemPopover from "./GradeItemPopover.svelte";
  import GradeMark from "./GradeMark.svelte";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    view: GradebookView;
    /** The rows in the chosen order. */
    rows: readonly GradebookRow[];
    valueOf: ValueOf;
    /** The report-grade item per term id. */
    finals: ReadonlyMap<string, GradeItemRecord>;
    readonly: boolean;
    courseId: string;
    directionOf: (key: string) => "asc" | "desc" | null;
    onSort: (key: string) => void;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    onEditItem: (item: GradeItemRecord) => void;
    onStudent?: (studentId: string) => void;
    /** Shown below the table inside the scroll box, so scrolling the table reaches it. */
    legend?: string;
  }

  let { scheme, items, view, rows, valueOf, finals, readonly, courseId, directionOf, onSort, onCell, onEditItem, onStudent = undefined, legend = undefined }: Props = $props();
  /** The year's counting items in time order, sorted once for every row's trend line. */
  let yearLine = $derived(timeline(scheme, items, "year"));

  let formatValue = $derived(valueFormatter(scheme));
  let classMeans = $derived(new Map(classSeries(scheme, items, view.ids, valueOf, "year").map((p) => [p.item.id, p.mean])));
  /** Open averages blocks as this browser remembers them for the course; null = never toggled, use the default. */
  let stored = $state.raw<Set<string> | null>(null);
  let open = $derived(stored ?? defaultOpen(scheme, view.rows));
  function toggleBlock(id: string) {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    stored = next;
    safeLocalStorage.setItem(openStorageKey(courseId), JSON.stringify([...next]));
  }
  /** Fixed widths for every column that is always there; the grade columns share the rest equally, down to `GRADE_COLUMN_MIN`, then the box scrolls sideways. */
  let widths = $derived(columnWidths(scheme, open, view.columns.length));
  let minWidth = $derived(widths.reduce<number>((sum, w) => sum + (w ?? GRADE_COLUMN_MIN), 0));
  /** The item whose details popover is open, with where its icon was clicked. */
  let info = $state.raw<{ item: GradeItemRecord; at: { x: number; y: number } } | null>(null);
  function showInfo(item: GradeItemRecord, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    info = { item, at: { x: r.left, y: r.bottom } };
  }
  const hatch = "bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_1px,transparent_1px_6px)]";
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";

  $effect.pre(() => {
    const key = openStorageKey(courseId);
    untrack(() => {
      stored = parseOpen(safeLocalStorage.getItem(key));
    });
  });
</script>

<TableScroller fill class="rounded-md border border-line bg-surface-raised">
  <table class="data-table data-table-compact data-table-hover table-fixed" style="min-width: {minWidth}rem">
    <colgroup>
      {#each widths as w, i (i)}<col style={w === null ? undefined : `width: ${w}rem`} />{/each}
    </colgroup>
    <GradebookHead {scheme} columns={view.columns} {open} {directionOf} {onSort} onToggle={toggleBlock} onInfo={showInfo} />
    <tbody>
      <GradebookClassRow {scheme} {view} {items} {valueOf} {formatValue} {open} />
      {#each rows as row (row.sid)}
        {@const { sid, left, name } = row}
        {@const risky = !left && atRisk(row.headline, scheme)}
        {@const values = view.columns.map((c) => valueOf(c.item.id, sid))}
        {@const fill = fillSegments(values)}
        <tr class={left ? "text-muted" : ""}>
          <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start font-medium whitespace-nowrap">
            <span class="flex items-center gap-1">
              {#if risky}<span class="shrink-0 text-danger-fg" title={$t("gradebook.table.atRisk")}><Icon icon={faTriangleExclamation} label={$t("gradebook.table.atRisk")} /></span>{/if}
              {#if onStudent}
                <button type="button" class="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-start font-[inherit] text-inherit underline decoration-dotted underline-offset-2 hover:text-accent hover:decoration-solid" title={$t("gradebook.table.openStudent", { student: name })} onclick={() => onStudent?.(sid)}>{name}</button>
              {:else}
                <span class="min-w-0 truncate" title={name}>{name}</span>
              {/if}
              {#if left}<span class="ms-1 text-xs">{$t("gradebook.table.left")}</span>{/if}
            </span>
          </th>
          {#each view.columns as col, i (col.item.id)}
            {@const cell = describeCell(view.ctx, col.item, sid)}
            {@const missing = !left && values[i] === null && !cell.text && view.filled.has(col.item.id)}
            <td class="relative px-0.5 text-center tabular-nums {missing ? hatch : ''} {col.termStart ? termEdge : ''}">
              <GradeCellFill segment={fill[i]} scale={scheme.scale} />
              <GradeMark item={col.item} {sid} studentName={name} {cell} {missing} {readonly} {onCell} />
            </td>
          {/each}
          <GradebookRowSummary
            {scheme}
            {row}
            classHeadline={classHeadlineFor(view, row)}
            {risky}
            series={studentSeries(yearLine, sid, valueOf)}
            {classMeans}
            {finals}
            entryMap={view.ctx.entryMap}
            {readonly}
            {onCell}
            {formatValue}
            {open}
          />
        </tr>
      {/each}
    </tbody>
  </table>
  {#if legend}<p class="sticky start-0 m-0 border-t border-line px-3 py-2 text-sm text-muted">{legend}</p>{/if}
</TableScroller>

<GradeItemPopover {info} {scheme} {courseId} {readonly} {onEditItem} onClose={() => (info = null)} />
