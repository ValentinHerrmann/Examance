<script lang="ts">
  import { gradeLabelText } from "#lib/analytics/gradeLabel";
  /** The grading key and class aggregates on a student's result page (issue #413); fed only by the sealed share header, so it runs without a session. */
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Card, TableScroller } from "#lib/components/ui";
  import ColumnChart from "#lib/components/stats/ColumnChart.svelte";
  import { gradeBands } from "#lib/components/stats/chartColumns";
  import type { ShareClassStats } from "#lib/sharing/shareCrypto";
  import type { GradingKeyRow } from "#lib/analytics/gradingKey";

  interface Props {
    gradingKey?: GradingKeyRow[];
    classStats?: ShareClassStats;
  }

  let { gradingKey, classStats }: Props = $props();

  let withPoints = $derived(gradingKey?.some((r) => r.minPoints !== null) ?? false);
  const DASH = "–";
  const num = (value: number | null, digits = 2) => (value === null ? DASH : $fmt.number(value, { maximumFractionDigits: digits }));
  let cards = $derived(
    classStats
      ? [
          [$t("sharing.portal.statsPapers"), String(classStats.count), ""],
          [$t("sharing.portal.statsMeanPoints"), num(classStats.meanPoints, 1), classStats.maxPoints === null ? "" : ` / ${num(classStats.maxPoints, 1)}`],
          [$t("sharing.portal.statsGradeAverage"), num(classStats.gradeAverage), ""],
        ]
      : []
  );
  // One plain layer over the percent domain: the grades' ranges, no per-point histogram.
  let layers = $derived(
    classStats
      ? [{ columns: gradeBands(classStats.grades.map((g) => ({ ...g, provisionalCount: 0 })), (v) => $fmt.number(v, { maximumFractionDigits: 2 }), $fmt.percent), fill: 0.9, labels: "axis" as const, values: true }]
      : []
  );
</script>

{#if gradingKey?.length}
  <Card class="flex min-w-0 flex-col gap-3">
    <h2 class="m-0 text-base font-semibold">{$t("sharing.portal.gradingKeyTitle")}</h2>
    <TableScroller>
      <table class="data-table data-table-compact w-full">
        <thead>
          <tr>
            <th>{$t("sharing.portal.grade")}</th>
            <th>{$t("sharing.portal.gradeLabel")}</th>
            <th class="text-right">{$t("sharing.portal.fromPercent")}</th>
            {#if withPoints}<th class="text-right">{$t("sharing.portal.fromPoints")}</th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each gradingKey as row, i (i)}
            <tr>
              <td>{row.grade}</td>
              <td>{gradeLabelText(row.label, $t)}</td>
              <td class="text-right tabular-nums">{$fmt.percent(row.minPercent / 100, 2)}</td>
              {#if withPoints}<td class="text-right tabular-nums">{num(row.minPoints)}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </TableScroller>
  </Card>
{/if}

{#if classStats}
  <Card class="flex min-w-0 flex-col gap-3">
    <h2 class="m-0 text-base font-semibold">{$t("sharing.portal.statsTitle")}</h2>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {#each cards as [label, value, suffix] (label)}
        <div class="flex flex-col gap-1 rounded-md border border-line px-4 py-3">
          <span class="text-sm text-muted">{label}</span>
          <span class="text-xl font-semibold tabular-nums text-content">{value}<span class="text-sm text-muted">{suffix}</span></span>
        </div>
      {/each}
    </div>
    {#if classStats.count > 0}
      <div class="min-w-0">
        <ColumnChart {layers} domain={100} ariaLabel={$t("sharing.portal.statsChart")} />
      </div>
    {/if}
  </Card>
{/if}
