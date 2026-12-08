<script lang="ts">
  /** The averages block at the end of a gradebook row (docs/dev/gradebook.md "Visualisation"): per open term its category averages (with two or more categories), the term average and the report grade (set, or suggested); a collapsed term one narrow cell tinted by its average. Then the year average, opened with its category averages and the year's report grade. The headline average (year, else the latest term) carries the trend arrow, the distance to the class (not in the collapsed year) and the risk outline; last the development sparkline, with the year block. */
  import { t } from "#lib/i18n";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { SeriesPoint } from "#lib/gradebook/insights";
  import { YEAR, developmentShown, edgeStyle, shownCategories, tintStyle, yearReportTerm, type GradebookRow } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeLineChart from "./GradeLineChart.svelte";
  import HeadlineAverage from "./HeadlineAverage.svelte";
  import ReportGrade from "./ReportGrade.svelte";

  interface Props {
    scheme: GradingScheme;
    row: GradebookRow;
    classHeadline: number | null;
    risky: boolean;
    series: readonly SeriesPoint[];
    /** Class mean per item id, the sparkline's reference line. */
    classMeans: ReadonlyMap<string, number>;
    /** The report-grade item per term id. */
    finals: ReadonlyMap<string, GradeItemRecord>;
    entryMap: ReadonlyMap<string, GradeEntryRecord>;
    readonly: boolean;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    formatValue: (v: number) => string;
    /** Open averages blocks: term ids and `YEAR`. */
    open: ReadonlySet<string>;
  }

  let { scheme, row, classHeadline, risky, series, classMeans, finals, entryMap, readonly, onCell, formatValue, open }: Props = $props();

  let chartRows = $derived(series.map((p) => ({ label: p.item.title ?? "", value: p.value, ref: classMeans.get(p.item.id) ?? null })));
  let categories = $derived(shownCategories(scheme));
  let yearTerm = $derived(yearReportTerm(scheme));
  let yearFinal = $derived(yearTerm ? finals.get(yearTerm) : undefined);
  let values = $derived(series.map((p) => p.value));
  const riskOutline = "outline-2 -outline-offset-2 outline-danger";
</script>

{#each scheme.terms as term (term.id)}
  {@const avg = row.terms.get(term.id)}
  {@const overall = avg?.overall ?? null}
  {#if !open.has(term.id)}
    {@const label = `${$t("gradebook.table.average")} ${term.name}: ${overall === null ? "–" : formatAverage(overall)}`}
    <td class="border-s-2 border-s-line-strong" style={tintStyle(overall, scheme.scale)} title={label}><span class="sr-only">{label}</span></td>
  {:else}
    {@const head = row.headlineTerm === term.id}
    {#each categories as cat (cat.id)}
      {@const c = avg?.categories.get(cat.id) ?? null}
      <td class="border-s-4 text-center tabular-nums" style={edgeStyle(c, scheme.scale)}>{c === null ? "" : formatAverage(c)}</td>
    {/each}
    <td class="border-s-4 text-center font-bold tabular-nums {head && risky ? riskOutline : ''}" style={edgeStyle(overall, scheme.scale)}>
      {#if head}<HeadlineAverage {scheme} value={overall} {classHeadline} {values} {formatValue} />{:else if overall !== null}{formatAverage(overall)}{/if}
    </td>
    {#if term.id !== yearTerm}
      {@const final = finals.get(term.id)}
      <td class="text-center">
        <ReportGrade {scheme} item={final} entry={final ? entryMap.get(`${final.id}|${row.sid}`) : undefined} average={overall} sid={row.sid} studentName={row.name} {readonly} {onCell} />
      </td>
    {/if}
  {/if}
{/each}
{#if scheme.yearAverage}
  {@const yearOpen = open.has(YEAR)}
  {#if yearOpen}
    {#each categories as cat (cat.id)}
      {@const c = row.terms.get(YEAR)?.categories.get(cat.id) ?? null}
      <td class="border-s-4 text-center tabular-nums" style={edgeStyle(c, scheme.scale)}>{c === null ? "" : formatAverage(c)}</td>
    {/each}
  {/if}
  <td class="border-s-4 text-center font-bold tabular-nums {risky ? riskOutline : ''}" style={edgeStyle(row.year, scheme.scale)}>
    <HeadlineAverage {scheme} value={row.year} {classHeadline} {values} {formatValue} distance={yearOpen} />
  </td>
  {#if yearOpen}
    <td class="text-center">
      <ReportGrade {scheme} item={yearFinal} entry={yearFinal ? entryMap.get(`${yearFinal.id}|${row.sid}`) : undefined} average={row.year} sid={row.sid} studentName={row.name} {readonly} {onCell} />
    </td>
  {/if}
{/if}
{#if developmentShown(scheme, open)}
  <td class="text-center">
    {#if chartRows.length > 1}
      <span class="inline-block align-middle">
        <GradeLineChart compact rows={chartRows} scale={scheme.scale} format={formatValue} ariaLabel={$t("gradebook.table.sparkline", { student: row.name, values: chartRows.map((r) => formatValue(r.value)).join(", ") })} />
      </span>
    {/if}
  </td>
{/if}
