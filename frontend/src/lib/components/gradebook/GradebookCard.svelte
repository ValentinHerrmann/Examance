<script lang="ts">
  /** One student on a phone (docs/dev/gradebook.md "Visualisation"): everything the table row shows. The head stays scannable while scrolling (risk, name, headline average with trend and distance); below, the year's grades as one strip of small chips by date carrying the table's fill graph (dashed edge where a term starts; the caption opens the details), then one line with each other term's average (no line chart: it confused on phones). A report grade shows in brackets only where it differs from the suggestion; tapping an average (the headline at the top: the year's, or the latest term's) opens its report grade. Kept compact so several cards fit on a screen. Category averages only with two or more categories. */
  import { t } from "#lib/i18n";
  import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import { atRisk, fillSegments, studentSeries, type SeriesPoint } from "#lib/gradebook/insights";
  import { changedReport, classHeadlineFor, describeCell, edgeStyle, shownCategories, valueFormatter, yearReportTerm, type GradebookRow, type GradebookView } from "#lib/gradebook/gradebookView";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeCellFill from "./GradeCellFill.svelte";
  import GradeItemLabel from "./GradeItemLabel.svelte";
    import GradeMark from "./GradeMark.svelte";
  import HeadlineAverage from "./HeadlineAverage.svelte";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    view: GradebookView;
    row: GradebookRow;
    valueOf: ValueOf;
    /** The year's counting items in time order (`timeline`), computed once by the card list. */
    yearLine: readonly GradeItemRecord[];
    finals: ReadonlyMap<string, GradeItemRecord>;
    readonly: boolean;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    onStudent?: (studentId: string) => void;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { scheme, items, view, row, valueOf, yearLine, finals, readonly, onCell, onStudent = undefined, onInfo }: Props = $props();

  let formatValue = $derived(valueFormatter(scheme));
  let risky = $derived(!row.left && atRisk(row.headline, scheme));
  let series: SeriesPoint[] = $derived(studentSeries(yearLine, row.sid, valueOf));
  let categories = $derived(shownCategories(scheme));
  let yearTerm = $derived(yearReportTerm(scheme));
  /** The report-grade item behind the headline (the year's, or without a year average the headline term's), reached by tapping the headline at the top. */
  let headReport = $derived(finals.get(row.headlineTerm ?? yearTerm ?? ""));
  let headChanged = $derived(changedReport(headReport ? view.ctx.entryMap.get(`${headReport.id}|${row.sid}`) : undefined, headReport, scheme, row.headline));
  /** The terms in the averages line: every one but the headline's, which shows at the top. */
  let lineTerms = $derived(scheme.terms.filter((term) => term.id !== row.headlineTerm));
  const headBox = "flex shrink-0 items-baseline gap-1.5 rounded-md border-0 border-s-4 bg-transparent px-1.5 py-0.5 font-bold tabular-nums pointer-coarse:min-h-11 pointer-coarse:items-center";
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  let values = $derived(view.columns.map((c) => valueOf(c.item.id, row.sid)));
  let fill = $derived(fillSegments(values));
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
  const hatch = "bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_1px,transparent_1px_6px)]";
</script>

<article class="rounded-lg border border-line bg-surface-raised px-2 pb-2 {row.left ? 'text-muted' : ''} {risky ? 'border-s-4 border-s-danger' : ''}" aria-label={row.name}>
  <header class="sticky top-0 z-1 -mx-2 flex items-center gap-2 rounded-t-lg bg-surface-raised px-2 py-1.5">
    {#if risky}<span class="shrink-0 text-danger-fg" title={$t("gradebook.table.atRisk")}><Icon icon={faTriangleExclamation} label={$t("gradebook.table.atRisk")} /></span>{/if}
    <div class="min-w-0 flex-1">
      {#if onStudent}
        <button type="button" class="max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-start font-semibold text-inherit underline decoration-dotted underline-offset-2" title={$t("gradebook.table.openStudent", { student: row.name })} onclick={() => onStudent?.(row.sid)}>{row.name}</button>
      {:else}
        <span class="block truncate font-semibold">{row.name}</span>
      {/if}
      {#if row.left}<span class="text-xs">{$t("gradebook.table.left")}</span>{/if}
    </div>
    <button type="button" class="{headBox} cursor-pointer text-inherit disabled:cursor-default" style={edgeStyle(row.headline, scheme.scale)} disabled={readonly || !headReport} data-cell={headReport ? `${headReport.id}|${row.sid}` : undefined} onclick={(e) => headReport && onCell(headReport, row.sid, e.currentTarget)}>
      <span class="text-xs font-normal text-muted">{row.headlineTerm === null ? $t("gradebook.table.year") : termName(row.headlineTerm)}</span>
      <HeadlineAverage {scheme} value={row.headline} classHeadline={classHeadlineFor(view, row)} values={series.map((p) => p.value)} {formatValue} />
      {#if headChanged}<span title={$t("gradebook.table.final")}><span class="sr-only">{$t("gradebook.table.final")}</span>({headChanged})</span>{/if}
      {#if headReport && !readonly}<span class="sr-only">– {$t("gradebook.table.finalLabel", { student: row.name })}</span>{/if}
    </button>
  </header>
  {#if view.columns.length}
    <ul class="m-0 mt-1 flex list-none flex-wrap p-0">
      {#each view.columns as col, i (col.item.id)}
        {@const cell = describeCell(view.ctx, col.item, row.sid)}
        {@const missing = !row.left && values[i] === null && !cell.text && view.filled.has(col.item.id)}
        <li class="relative w-11 text-center text-sm tabular-nums {missing ? hatch : ''} {col.termStart ? termEdge : ''}" title={col.termStart ? termName(col.termId) : undefined}>
          <GradeCellFill segment={fill[i]} scale={scheme.scale} />
          <GradeItemLabel item={col.item} {onInfo} />
          <GradeMark item={col.item} sid={row.sid} studentName={row.name} {cell} {missing} {readonly} {onCell} dense />
        </li>
      {/each}
    </ul>
  {/if}
  <ul class="m-0 mt-1 flex list-none flex-wrap gap-1.5 border-t border-line p-0 pt-1.5 text-sm" aria-label={$t("gradebook.table.termAveragesLabel")}>
    {#each lineTerms as term (term.id)}
      {@const avg = row.terms.get(term.id)}
      {@const final = term.id === yearTerm ? undefined : finals.get(term.id)}
      {@const overall = avg?.overall ?? null}
      {@const changed = changedReport(final ? view.ctx.entryMap.get(`${final.id}|${row.sid}`) : undefined, final, scheme, overall)}
      <li>
        <button type="button" class="inline-flex cursor-pointer items-baseline gap-1 rounded border-0 border-s-4 bg-transparent px-1 text-inherit tabular-nums disabled:cursor-default pointer-coarse:min-h-11 pointer-coarse:items-center" style={edgeStyle(overall, scheme.scale)} disabled={readonly || !final} data-cell={final ? `${final.id}|${row.sid}` : undefined} onclick={(e) => final && onCell(final, row.sid, e.currentTarget)}>
          <span class="text-xs text-muted">{term.name}</span>
          {#each categories as cat (cat.id)}
            {@const c = avg?.categories.get(cat.id) ?? null}
            <span class="text-xs"><span class="inline-block max-w-[7ch] truncate align-bottom text-muted" title={cat.name}>{cat.name}</span> {c === null ? "–" : formatAverage(c)}</span>
          {/each}
          <span class="font-bold">{overall === null ? "–" : formatAverage(overall)}</span>
          {#if changed}<span title={$t("gradebook.table.final")}><span class="sr-only">{$t("gradebook.table.final")}</span>({changed})</span>{/if}
          {#if final && !readonly}<span class="sr-only">– {$t("gradebook.table.finalLabel", { student: row.name })}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
</article>
