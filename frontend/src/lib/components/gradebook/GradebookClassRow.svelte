<script lang="ts">
  /** The grade table's first row, the class average (docs/dev/gradebook.md "Visualisation"): each column's mean with a tiny distribution strip over the class's fill graph, each open average's class mean (a collapsed term tinted by it), and the class development with its best-to-worst band. */
  import { t } from "#lib/i18n";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { itemAverage, type ValueOf } from "#lib/gradebook/averages";
  import { classSeries, fillSegments } from "#lib/gradebook/insights";
  import { YEAR, developmentShown, shownCategories, tintStyle, yearReportTerm, type GradebookView } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeCellFill from "./GradeCellFill.svelte";
  import GradeDistribution from "./GradeDistribution.svelte";
  import GradeLineChart from "./GradeLineChart.svelte";

  interface Props {
    scheme: GradingScheme;
    view: GradebookView;
    items: readonly GradeItemRecord[];
    valueOf: ValueOf;
    formatValue: (v: number) => string;
    /** Open averages blocks: term ids and `YEAR`. */
    open: ReadonlySet<string>;
  }

  let { scheme, view, items, valueOf, formatValue, open }: Props = $props();

  let active = $derived(view.rows.filter((r) => !r.left));
  let means = $derived(view.columns.map((c) => itemAverage(c.item.id, view.ids, valueOf)));
  let fill = $derived(fillSegments(means));
  let categories = $derived(shownCategories(scheme));
  let yearTerm = $derived(yearReportTerm(scheme));
  let chartRows = $derived(classSeries(scheme, items, view.ids, valueOf, "year").map((p) => ({ label: p.item.title ?? "", value: p.mean, min: p.min, max: p.max })));
  const shown = (v: number | null, format: (v: number) => string) => (v === null ? "" : format(v));
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
  const cellClass = "border-s-4 border-transparent text-center text-sm text-muted tabular-nums";
</script>

<tr class="border-b-2 border-line-strong bg-surface-inset/40">
  <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start">{$t("gradebook.table.classAverage")}</th>
  {#each view.columns as col, i (col.item.id)}
    <td class="relative text-center text-sm text-muted tabular-nums {col.termStart ? termEdge : ''}">
      <GradeCellFill segment={fill[i]} scale={scheme.scale} />
      <span class="relative block"><GradeDistribution scale={scheme.scale} values={view.ids.map((id) => valueOf(col.item.id, id))} mean={shown(means[i], formatValue)} /></span>
    </td>
  {/each}
  {#each scheme.terms as term (term.id)}
    {@const mean = view.classTerms.get(term.id)?.overall ?? null}
    {#if open.has(term.id)}
      {#each categories as cat (cat.id)}
        {@const values = active.map((r) => r.terms.get(term.id)?.categories.get(cat.id) ?? null)}
        <td class={cellClass}><GradeDistribution scale={scheme.scale} {values} mean={shown(view.classTerms.get(term.id)?.categories.get(cat.id) ?? null, formatAverage)} /></td>
      {/each}
      {@const values = active.map((r) => r.terms.get(term.id)?.overall ?? null)}
      <td class={cellClass}><GradeDistribution scale={scheme.scale} {values} mean={shown(mean, formatAverage)} /></td>
      {#if term.id !== yearTerm}<td></td>{/if}
    {:else}
      {@const label = `${$t("gradebook.table.average")} ${term.name}: ${mean === null ? "–" : formatAverage(mean)}`}
      <td class="border-s-2 border-s-line-strong" style={tintStyle(mean, scheme.scale)} title={label}><span class="sr-only">{label}</span></td>
    {/if}
  {/each}
  {#if scheme.yearAverage}
    {#if open.has(YEAR)}
      {#each categories as cat (cat.id)}
        {@const values = active.map((r) => r.terms.get(YEAR)?.categories.get(cat.id) ?? null)}
        <td class={cellClass}><GradeDistribution scale={scheme.scale} {values} mean={shown(view.classTerms.get(YEAR)?.categories.get(cat.id) ?? null, formatAverage)} /></td>
      {/each}
    {/if}
    <td class={cellClass}><GradeDistribution scale={scheme.scale} values={active.map((r) => r.year)} mean={shown(view.classYear, formatAverage)} /></td>
    {#if open.has(YEAR)}<td></td>{/if}
  {/if}
  {#if developmentShown(scheme, open)}
    <td class="text-center">
      {#if chartRows.length > 1}
        <span class="inline-block align-middle">
          <GradeLineChart compact rows={chartRows} scale={scheme.scale} format={formatValue} ariaLabel={$t("gradebook.table.classSparkline", { values: chartRows.map((r) => formatValue(r.value)).join(", ") })} />
        </span>
      {/if}
    </td>
  {/if}
</tr>
