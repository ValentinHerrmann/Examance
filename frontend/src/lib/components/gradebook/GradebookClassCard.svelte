<script lang="ts">
  /** The class on a phone, first above the student cards (docs/dev/gradebook.md "Visualisation"): the class row of the table as a card, as compact as the student cards: each grade's mean and distribution on the class fill graph, the class development with its best-to-worst band, and one line per term's and the year's class averages. */
  import { t } from "#lib/i18n";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { itemAverage, type ValueOf } from "#lib/gradebook/averages";
  import { classSeries, fillSegments } from "#lib/gradebook/insights";
  import { edgeStyle, shownCategories, valueFormatter, type GradebookView } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeCellFill from "./GradeCellFill.svelte";
  import GradeItemLabel from "./GradeItemLabel.svelte";
  import GradeDistribution from "./GradeDistribution.svelte";
  import GradeLineChart from "./GradeLineChart.svelte";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    view: GradebookView;
    valueOf: ValueOf;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { scheme, items, view, valueOf, onInfo }: Props = $props();

  let formatValue = $derived(valueFormatter(scheme));
  let active = $derived(view.rows.filter((r) => !r.left));
  let chartRows = $derived(classSeries(scheme, items, view.ids, valueOf, "year").map((p) => ({ label: p.item.title ?? "", value: p.mean, min: p.min, max: p.max })));
  let means = $derived(view.columns.map((c) => itemAverage(c.item.id, view.ids, valueOf)));
  let fill = $derived(fillSegments(means));
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  const shown = (v: number | null, format: (v: number) => string) => (v === null ? "" : format(v));
</script>

<article class="rounded-lg border-2 border-line-strong bg-surface-inset/40 px-2 pb-2" aria-label={$t("gradebook.table.classAverage")}>
  <h3 class="m-0 py-1.5 text-base font-semibold">{$t("gradebook.table.classAverage")}</h3>
  {#if chartRows.length > 1}
    <GradeLineChart compact compactWidth={280} rows={chartRows} scale={scheme.scale} format={formatValue} ariaLabel={$t("gradebook.table.classSparkline", { values: chartRows.map((r) => formatValue(r.value)).join(", ") })} />
  {/if}
  {#if view.columns.length}
    <ul class="m-0 mt-1 flex list-none flex-wrap p-0">
      {#each view.columns as col, i (col.item.id)}
        <li class="relative w-11 pb-0.5 text-center text-xs text-muted tabular-nums {col.termStart ? termEdge : ''}" title={col.termStart ? termName(col.termId) : undefined}>
          <GradeCellFill segment={fill[i]} scale={scheme.scale} />
          <GradeItemLabel item={col.item} {onInfo} />
          <span class="relative block"><GradeDistribution scale={scheme.scale} values={view.ids.map((id) => valueOf(col.item.id, id))} mean={shown(means[i], formatValue)} /></span>
        </li>
      {/each}
    </ul>
  {/if}
  <dl class="m-0 mt-1.5 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-0.5 border-t border-line pt-1.5 text-sm">
    {#each scheme.terms as term (term.id)}
      {@const avg = view.classTerms.get(term.id)}
      {@const overall = avg?.overall ?? null}
      <dt class="text-xs text-muted">{term.name}</dt>
      <dd class="m-0 flex flex-wrap gap-1">
        {#each shownCategories(scheme) as cat (cat.id)}
          {@const c = avg?.categories.get(cat.id) ?? null}
          <span class="inline-flex items-center gap-1 rounded border-s-4 px-1 tabular-nums" style={edgeStyle(c, scheme.scale)}><span class="text-xs text-muted">{cat.name}</span> {shown(c, formatAverage) || "–"}<GradeDistribution scale={scheme.scale} values={active.map((r) => r.terms.get(term.id)?.categories.get(cat.id) ?? null)} mean="" /></span>
        {/each}
        <span class="inline-flex items-center gap-1 rounded border-s-4 px-1 font-bold tabular-nums" style={edgeStyle(overall, scheme.scale)}><span class="text-xs font-normal text-muted">{$t("gradebook.table.average")}</span> {shown(overall, formatAverage) || "–"}<GradeDistribution scale={scheme.scale} values={active.map((r) => r.terms.get(term.id)?.overall ?? null)} mean="" /></span>
      </dd>
    {/each}
    {#if scheme.yearAverage}
      <dt class="text-xs font-semibold text-muted">{$t("gradebook.table.year")}</dt>
      <dd class="m-0"><span class="inline-flex items-center gap-1 rounded border-s-4 px-1 font-bold tabular-nums" style={edgeStyle(view.classYear, scheme.scale)}>{shown(view.classYear, formatAverage) || "–"}<GradeDistribution scale={scheme.scale} values={active.map((r) => r.year)} mean="" /></span></dd>
    {/if}
  </dl>
</article>
