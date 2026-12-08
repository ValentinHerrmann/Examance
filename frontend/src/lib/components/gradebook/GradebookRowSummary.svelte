<script lang="ts">
  /** The summary cells at the end of a gradebook row (docs/dev/gradebook.md "Visualisation"): term averages (whole-year scope), the overall average with trend arrow, distance to the class and risk outline, the development sparkline and the report grade. */
  import { t } from "#lib/i18n";
  import { faArrowRight, faArrowTrendDown, faArrowTrendUp } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { better, trendOf, type SeriesPoint } from "#lib/gradebook/insights";
  import { formatAverage, formatEntry } from "#lib/gradebook/scales";
  import GradeLineChart from "./GradeLineChart.svelte";

  interface Props {
    scheme: GradingScheme;
    sid: string;
    studentName: string;
    /** One per term column, in order; empty outside the whole-year scope. */
    termAverages: readonly (number | null)[];
    overall: number | null;
    classOverall: number | null;
    risky: boolean;
    series: readonly SeriesPoint[];
    /** Class mean per item id, the sparkline's reference line. */
    classMeans: ReadonlyMap<string, number>;
    finalItem?: GradeItemRecord;
    final?: GradeEntryRecord;
    readonly: boolean;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    stepStyle: (v: number | null) => string;
    formatValue: (v: number) => string;
  }

  let { scheme, sid, studentName, termAverages, overall, classOverall, risky, series, classMeans, finalItem = undefined, final = undefined, readonly, onCell, stepStyle, formatValue }: Props = $props();

  const TREND = {
    up: { icon: faArrowTrendUp, class: "text-success-fg", key: "gradebook.table.trendUp" },
    down: { icon: faArrowTrendDown, class: "text-danger-fg", key: "gradebook.table.trendDown" },
    flat: { icon: faArrowRight, class: "text-muted", key: "gradebook.table.trendFlat" },
  } as const;

  let trend = $derived(trendOf(series.map((p) => p.value), scheme.scale));
  let delta = $derived(overall === null || classOverall === null ? null : overall - classOverall);
  /** Signed with a real minus; a near-zero gap is "±0.00" and stays grey. */
  function signOf(d: number): string {
    if (Math.abs(d) < 0.005) return "±";
    return d > 0 ? "+" : "−";
  }
  let deltaText = $derived(delta === null ? "" : signOf(delta) + formatAverage(Math.abs(delta)));
  let deltaClass = $derived.by(() => {
    if (delta === null || Math.abs(delta) < 0.005) return "text-muted";
    return overall !== null && classOverall !== null && better(overall, classOverall, scheme.scale) ? "text-success-fg" : "text-danger-fg";
  });
  let chartRows = $derived(series.map((p) => ({ label: p.item.title ?? "", value: p.value, ref: classMeans.get(p.item.id) ?? null })));
</script>

{#each termAverages as value, i (i)}
  <td class="border-s-4 text-center font-semibold tabular-nums" style={stepStyle(value)}>{value === null ? "" : formatAverage(value)}</td>
{/each}
<td class="border-s-4 text-center font-bold tabular-nums {risky ? 'outline-2 -outline-offset-2 outline-danger' : ''}" style={stepStyle(overall)}>
  {#if overall !== null}
    <span class="inline-flex items-center gap-1">
      {formatAverage(overall)}
      {#if trend}
        {@const look = TREND[trend.direction]}
        {@const tip = $t(look.key) + " – " + $t("gradebook.table.trendDetail", { recent: formatValue(trend.recent), before: formatValue(trend.before) })}
        <span class="text-xs {look.class}" title={tip}><Icon icon={look.icon} label={tip} /></span>
      {/if}
    </span>
    {#if delta !== null}
      {@const tip = $t("gradebook.table.delta", { value: formatAverage(classOverall ?? 0) })}
      <span class="block text-xs leading-tight font-normal {deltaClass}" title={tip} aria-label={`${deltaText}, ${tip}`}>{deltaText}</span>
    {/if}
  {/if}
</td>
<td class="text-center">
  {#if chartRows.length > 1}
    <span class="inline-block align-middle">
      <GradeLineChart compact rows={chartRows} scale={scheme.scale} format={formatValue} ariaLabel={$t("gradebook.table.sparkline", { student: studentName, values: chartRows.map((r) => formatValue(r.value)).join(", ") })} />
    </span>
  {/if}
</td>
{#if finalItem}
  <td class="text-center">
    <button
      type="button"
      class="min-h-8 w-full min-w-10 cursor-pointer rounded-md border-0 bg-transparent font-bold tabular-nums hover:bg-surface-inset disabled:cursor-default pointer-coarse:min-h-11"
      disabled={readonly}
      aria-label={$t("gradebook.table.finalLabel", { student: studentName })}
      data-cell="{finalItem.id}|{sid}"
      onclick={(e) => finalItem && onCell(finalItem, sid, e.currentTarget)}>{final ? formatEntry(final, finalItem, scheme) : ""}</button
    >
  </td>
{/if}
