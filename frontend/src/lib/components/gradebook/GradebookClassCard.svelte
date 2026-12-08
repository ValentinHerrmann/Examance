<script lang="ts">
  /** The class on a phone, first above the student cards (docs/dev/gradebook.md "Visualisation"): the class row of the table as a card, with each grade's mean and distribution, the class development with its best-to-worst band, and each term's and the year's class averages. */
  import { t } from "#lib/i18n";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { itemAverage, type ValueOf } from "#lib/gradebook/averages";
  import { classSeries } from "#lib/gradebook/insights";
  import { edgeStyle, shownCategories, valueFormatter, type GradebookView } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeItemInfo from "./GradeItemInfo.svelte";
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
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  const shown = (v: number | null, format: (v: number) => string) => (v === null ? "" : format(v));
</script>

<article class="rounded-lg border-2 border-line-strong bg-surface-inset/40 p-3" aria-label={$t("gradebook.table.classAverage")}>
  <h3 class="m-0 text-base font-semibold">{$t("gradebook.table.classAverage")}</h3>
  {#if chartRows.length > 1}
    <div class="mt-2">
      <GradeLineChart compact compactWidth={280} rows={chartRows} scale={scheme.scale} format={formatValue} ariaLabel={$t("gradebook.table.classSparkline", { values: chartRows.map((r) => formatValue(r.value)).join(", ") })} />
    </div>
  {/if}
  {#if view.columns.length}
    <ul class="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0">
      {#each view.columns as col (col.item.id)}
        {#if col.termStart}
          <li class="mt-1 basis-full border-t border-dashed border-line-strong pt-1 text-xs text-muted">{termName(col.termId)}</li>
        {/if}
        <li class="w-18 rounded-md border border-line pb-1 text-center text-sm text-muted tabular-nums">
          <span class="flex items-start justify-center gap-0.5 pt-0.5"><GradeItemLabel item={col.item} /><GradeItemInfo item={col.item} {onInfo} /></span>
          <GradeDistribution scale={scheme.scale} values={view.ids.map((id) => valueOf(col.item.id, id))} mean={shown(itemAverage(col.item.id, view.ids, valueOf), formatValue)} />
        </li>
      {/each}
    </ul>
  {/if}
  <dl class="m-0 mt-3 grid gap-2">
    {#each scheme.terms as term (term.id)}
      {@const avg = view.classTerms.get(term.id)}
      {@const overall = avg?.overall ?? null}
      <div class="flex flex-wrap items-end gap-x-3 gap-y-1 border-t border-line pt-2 text-sm">
        <dt class="basis-full text-xs font-semibold text-muted">{term.name}</dt>
        {#each shownCategories(scheme) as cat (cat.id)}
          {@const c = avg?.categories.get(cat.id) ?? null}
          <dd class="m-0 rounded border-s-4 px-1.5 text-center tabular-nums" style={edgeStyle(c, scheme.scale)}>
            <span class="block text-xs text-muted">{$t("gradebook.table.average")} {cat.name}</span>
            <GradeDistribution scale={scheme.scale} values={active.map((r) => r.terms.get(term.id)?.categories.get(cat.id) ?? null)} mean={shown(c, formatAverage)} />
          </dd>
        {/each}
        <dd class="m-0 rounded border-s-4 px-1.5 text-center font-bold tabular-nums" style={edgeStyle(overall, scheme.scale)}>
          <span class="block text-xs font-normal text-muted">{$t("gradebook.table.average")}</span>
          <GradeDistribution scale={scheme.scale} values={active.map((r) => r.terms.get(term.id)?.overall ?? null)} mean={shown(overall, formatAverage)} />
        </dd>
      </div>
    {/each}
    {#if scheme.yearAverage}
      <div class="flex items-end gap-3 border-t border-line pt-2 text-sm">
        <dt class="text-xs font-semibold text-muted">{$t("gradebook.table.year")}</dt>
        <dd class="m-0 rounded border-s-4 px-1.5 text-center font-bold tabular-nums" style={edgeStyle(view.classYear, scheme.scale)}>
          <GradeDistribution scale={scheme.scale} values={active.map((r) => r.year)} mean={shown(view.classYear, formatAverage)} />
        </dd>
      </div>
    {/if}
  </dl>
</article>
