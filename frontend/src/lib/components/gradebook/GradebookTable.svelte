<script lang="ts">
  /** The course's grade table on wider screens (issue #375, docs/dev/gradebook.md "Visualisation"): students down; the year's grades across by date with a dashed edge where a term starts and the row's development line faintly behind; then each term's averages and report grade, the year average and the development sparkline. The class average is the first row. A tap on a cell edits it in place (`GradeCellEditor`). */
  import { t } from "#lib/i18n";
  import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Button, Icon, Panel, Popover, TableScroller, actionIcons } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import { atRisk, classSeries, studentSeries, traceSegments } from "#lib/gradebook/insights";
  import { classHeadlineFor, describeCell, tintStyle, valueFormatter, type GradebookRow, type GradebookView } from "#lib/gradebook/gradebookView";
  import GradebookHead from "./GradebookHead.svelte";
  import GradebookClassRow from "./GradebookClassRow.svelte";
  import GradebookRowSummary from "./GradebookRowSummary.svelte";
  import GradeCellTrace from "./GradeCellTrace.svelte";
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
  }

  let { scheme, items, view, rows, valueOf, finals, readonly, courseId, directionOf, onSort, onCell, onEditItem, onStudent = undefined }: Props = $props();

  let formatValue = $derived(valueFormatter(scheme));
  let classMeans = $derived(new Map(classSeries(scheme, items, view.ids, valueOf, "year").map((p) => [p.item.id, p.mean])));
  /** The plain grade whose info popover is open, with where it was clicked. */
  let info = $state.raw<{ item: GradeItemRecord; at: { x: number; y: number } } | null>(null);
  function showInfo(item: GradeItemRecord, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    info = { item, at: { x: r.left, y: r.bottom } };
  }
  const hatch = "bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_1px,transparent_1px_6px)]";
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
</script>

<Panel bare>
<TableScroller maxHeight="max-h-[80dvh]">
  <table class="data-table data-table-compact data-table-hover">
    <GradebookHead {scheme} columns={view.columns} {courseId} {readonly} {directionOf} {onSort} {onEditItem} onInfo={showInfo} />
    <tbody>
      <GradebookClassRow {scheme} {view} {items} {valueOf} {formatValue} />
      {#each rows as row (row.sid)}
        {@const { sid, left, name } = row}
        {@const risky = !left && atRisk(row.headline, scheme)}
        {@const values = view.columns.map((c) => valueOf(c.item.id, sid))}
        {@const trace = traceSegments(values)}
        <tr class={left ? "text-muted" : ""}>
          <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start font-medium whitespace-nowrap">
            <span class="flex max-w-44 items-center gap-1">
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
            <td class="relative text-center tabular-nums {missing ? hatch : ''} {col.termStart ? termEdge : ''}" style={tintStyle(values[i], scheme.scale)}>
              <GradeCellTrace segment={trace[i]} scale={scheme.scale} />
              <GradeMark item={col.item} {sid} studentName={name} {cell} {missing} {readonly} {onCell} />
            </td>
          {/each}
          <GradebookRowSummary
            {scheme}
            {row}
            classHeadline={classHeadlineFor(view, row)}
            {risky}
            series={studentSeries(scheme, items, sid, valueOf, "year")}
            {classMeans}
            {finals}
            entryMap={view.ctx.entryMap}
            {readonly}
            {onCell}
            {formatValue}
          />
        </tr>
      {/each}
    </tbody>
  </table>
</TableScroller>
</Panel>

<Popover open={!!info} anchorPoint={info?.at ?? null} onClose={() => (info = null)} panelClass="w-max max-w-[min(22rem,calc(100vw-1rem))] p-3">
  {#if info}
    {@const item = info.item}
    <p class="m-0 mb-1 text-sm font-semibold">{item.title}</p>
    <p class="m-0 text-sm text-muted">{$t("gradebook.table.plainInfo")}</p>
    {#if !readonly}
      <div class="mt-2 flex justify-end">
        <Button size="sm" variant="outlined" icon={actionIcons.edit} onClick={() => { info = null; onEditItem(item); }}>{$t("common.edit")}</Button>
      </div>
    {/if}
  {/if}
</Popover>
