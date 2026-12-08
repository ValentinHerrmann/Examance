<script lang="ts">
  /** The class on a phone, first above the student cards (docs/dev/gradebook.md "Visualisation"): the class row of the table as a card, as compact as the student cards: each grade's mean and distribution on the class fill graph, then one line with each term's and the year's class average and distribution. */
  import { t } from "#lib/i18n";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { itemAverage, type ValueOf } from "#lib/gradebook/averages";
  import { fillSegments } from "#lib/gradebook/insights";
  import { edgeStyle, shownCategories, valueFormatter, type GradebookView } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeCellFill from "./GradeCellFill.svelte";
  import GradeItemLabel from "./GradeItemLabel.svelte";
  import GradeDistribution from "./GradeDistribution.svelte";

  interface Props {
    scheme: GradingScheme;
    view: GradebookView;
    valueOf: ValueOf;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { scheme, view, valueOf, onInfo }: Props = $props();

  let formatValue = $derived(valueFormatter(scheme));
  let active = $derived(view.rows.filter((r) => !r.left));
  let means = $derived(view.columns.map((c) => itemAverage(c.item.id, view.ids, valueOf)));
  let fill = $derived(fillSegments(means));
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  const shown = (v: number | null, format: (v: number) => string) => (v === null ? "" : format(v));
</script>

<article class="rounded-lg border-2 border-line-strong bg-surface-inset/40 px-2 pb-2" aria-label={$t("gradebook.table.classAverage")}>
  <h3 class="m-0 py-1.5 text-base font-semibold">{$t("gradebook.table.classAverage")}</h3>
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
  <ul class="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 border-t border-line p-0 pt-1.5 text-sm" aria-label={$t("gradebook.table.termAveragesLabel")}>
    {#each scheme.terms as term (term.id)}
      {@const avg = view.classTerms.get(term.id)}
      {@const overall = avg?.overall ?? null}
      <li class="inline-flex items-center gap-1 rounded border-s-4 px-1 tabular-nums" style={edgeStyle(overall, scheme.scale)}>
        <span class="text-xs text-muted">{term.name}</span>
        {#each shownCategories(scheme) as cat (cat.id)}
          {@const c = avg?.categories.get(cat.id) ?? null}
          <span class="text-xs"><span class="inline-block max-w-[7ch] truncate align-bottom text-muted" title={cat.name}>{cat.name}</span> {shown(c, formatAverage) || "–"}</span>
        {/each}
        <span class="font-bold">{shown(overall, formatAverage) || "–"}</span>
        <GradeDistribution scale={scheme.scale} values={active.map((r) => r.terms.get(term.id)?.overall ?? null)} mean="" />
      </li>
    {/each}
    {#if scheme.yearAverage}
      <li class="inline-flex items-center gap-1 rounded border-s-4 px-1 tabular-nums" style={edgeStyle(view.classYear, scheme.scale)}>
        <span class="text-xs font-semibold text-muted">{$t("gradebook.table.year")}</span>
        <span class="font-bold">{shown(view.classYear, formatAverage) || "–"}</span>
        <GradeDistribution scale={scheme.scale} values={active.map((r) => r.year)} mean="" />
      </li>
    {/if}
  </ul>
</article>
