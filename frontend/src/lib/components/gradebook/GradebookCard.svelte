<script lang="ts">
  /** One student on a phone (docs/dev/gradebook.md "Visualisation"): everything the table row shows. The head stays scannable while scrolling (risk, name, headline average with trend and distance, sparkline); below, the year's grades as chips by date with a divider per term, then each term's averages and report grade, and the year's average and report grade. Category averages only with two or more categories. */
  import { t } from "#lib/i18n";
  import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import { atRisk, studentSeries, type SeriesPoint } from "#lib/gradebook/insights";
  import { classHeadlineFor, describeCell, edgeStyle, shownCategories, tintStyle, valueFormatter, yearReportTerm, type GradebookRow, type GradebookView } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeItemInfo from "./GradeItemInfo.svelte";
  import GradeItemLabel from "./GradeItemLabel.svelte";
  import GradeLineChart from "./GradeLineChart.svelte";
  import GradeMark from "./GradeMark.svelte";
  import HeadlineAverage from "./HeadlineAverage.svelte";
  import ReportGrade from "./ReportGrade.svelte";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    view: GradebookView;
    row: GradebookRow;
    valueOf: ValueOf;
    classMeans: ReadonlyMap<string, number>;
    finals: ReadonlyMap<string, GradeItemRecord>;
    readonly: boolean;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    onStudent?: (studentId: string) => void;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { scheme, items, view, row, valueOf, classMeans, finals, readonly, onCell, onStudent = undefined, onInfo }: Props = $props();

  let formatValue = $derived(valueFormatter(scheme));
  let risky = $derived(!row.left && atRisk(row.headline, scheme));
  let series: SeriesPoint[] = $derived(studentSeries(scheme, items, row.sid, valueOf, "year"));
  let chartRows = $derived(series.map((p) => ({ label: p.item.title ?? "", value: p.value, ref: classMeans.get(p.item.id) ?? null })));
  let categories = $derived(shownCategories(scheme));
  let yearTerm = $derived(yearReportTerm(scheme));
  let yearFinal = $derived(yearTerm ? finals.get(yearTerm) : undefined);
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  const hatch = "bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_1px,transparent_1px_6px)]";
</script>

<article class="rounded-lg border border-line bg-surface-raised p-3 {row.left ? 'text-muted' : ''} {risky ? 'border-s-4 border-s-danger' : ''}" aria-label={row.name}>
  <header class="flex items-center gap-2">
    {#if risky}<span class="shrink-0 text-danger-fg" title={$t("gradebook.table.atRisk")}><Icon icon={faTriangleExclamation} label={$t("gradebook.table.atRisk")} /></span>{/if}
    <div class="min-w-0 flex-1">
      {#if onStudent}
        <button type="button" class="max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-start font-semibold text-inherit underline decoration-dotted underline-offset-2 pointer-coarse:min-h-11" title={$t("gradebook.table.openStudent", { student: row.name })} onclick={() => onStudent?.(row.sid)}>{row.name}</button>
      {:else}
        <span class="block truncate font-semibold">{row.name}</span>
      {/if}
      {#if row.left}<span class="text-xs">{$t("gradebook.table.left")}</span>{/if}
    </div>
    <div class="shrink-0 rounded-md border-s-4 px-2 py-1 text-center font-bold tabular-nums" style={edgeStyle(row.headline, scheme.scale)}>
      <span class="block text-xs font-normal text-muted">{row.headlineTerm === null ? $t("gradebook.table.year") : termName(row.headlineTerm)}</span>
      <HeadlineAverage {scheme} value={row.headline} classHeadline={classHeadlineFor(view, row)} values={series.map((p) => p.value)} {formatValue} />
    </div>
  </header>
  {#if chartRows.length > 1}
    <div class="mt-2">
      <GradeLineChart compact compactWidth={280} rows={chartRows} scale={scheme.scale} format={formatValue} ariaLabel={$t("gradebook.table.sparkline", { student: row.name, values: chartRows.map((r) => formatValue(r.value)).join(", ") })} />
    </div>
  {/if}
  {#if view.columns.length}
    <ul class="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0">
      {#each view.columns as col (col.item.id)}
        {@const value = valueOf(col.item.id, row.sid)}
        {@const cell = describeCell(view.ctx, col.item, row.sid)}
        {@const missing = !row.left && value === null && !cell.text && view.filled.has(col.item.id)}
        {#if col.termStart}
          <li class="mt-1 basis-full border-t border-dashed border-line-strong pt-1 text-xs text-muted">{termName(col.termId)}</li>
        {/if}
        <li class="w-18 rounded-md border border-line text-center text-sm tabular-nums {missing ? hatch : ''}" style={tintStyle(value, scheme.scale)}>
          <span class="flex items-start justify-center gap-0.5 pt-0.5"><GradeItemLabel item={col.item} /><GradeItemInfo item={col.item} {onInfo} /></span>
          <GradeMark item={col.item} sid={row.sid} studentName={row.name} {cell} {missing} {readonly} {onCell} />
        </li>
      {/each}
    </ul>
  {/if}
  <dl class="m-0 mt-3 grid gap-2">
    {#each scheme.terms as term (term.id)}
      {@const avg = row.terms.get(term.id)}
      {@const final = finals.get(term.id)}
      {@const overall = avg?.overall ?? null}
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2 text-sm">
        <dt class="basis-full text-xs font-semibold text-muted">{term.name}</dt>
        {#each categories as cat (cat.id)}
          {@const c = avg?.categories.get(cat.id) ?? null}
          <dd class="m-0 rounded border-s-4 px-1.5 tabular-nums" style={edgeStyle(c, scheme.scale)}><span class="text-xs text-muted">{$t("gradebook.table.average")} {cat.name}</span> {c === null ? "–" : formatAverage(c)}</dd>
        {/each}
        <dd class="m-0 rounded border-s-4 px-1.5 font-bold tabular-nums" style={edgeStyle(overall, scheme.scale)}><span class="text-xs font-normal text-muted">{$t("gradebook.table.average")}</span> {overall === null ? "–" : formatAverage(overall)}</dd>
        {#if term.id !== yearTerm}
          <dd class="m-0 ms-auto flex items-center gap-1"><span class="text-xs text-muted">{$t("gradebook.table.final")}</span><span class="w-14"><ReportGrade {scheme} item={final} entry={final ? view.ctx.entryMap.get(`${final.id}|${row.sid}`) : undefined} average={overall} sid={row.sid} studentName={row.name} {readonly} {onCell} /></span></dd>
        {/if}
      </div>
    {/each}
    {#if scheme.yearAverage}
      <div class="flex items-center gap-3 border-t border-line pt-2 text-sm">
        <dt class="text-xs font-semibold text-muted">{$t("gradebook.table.year")}</dt>
        <dd class="m-0 rounded border-s-4 px-1.5 font-bold tabular-nums" style={edgeStyle(row.year, scheme.scale)}>{row.year === null ? "–" : formatAverage(row.year)}</dd>
        <dd class="m-0 ms-auto flex items-center gap-1"><span class="text-xs text-muted">{$t("gradebook.table.final")}</span><span class="w-14"><ReportGrade {scheme} item={yearFinal} entry={yearFinal ? view.ctx.entryMap.get(`${yearFinal.id}|${row.sid}`) : undefined} average={row.year} sid={row.sid} studentName={row.name} {readonly} {onCell} /></span></dd>
      </div>
    {/if}
  </dl>
</article>
