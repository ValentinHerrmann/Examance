<script lang="ts">
  import { t } from '#lib/i18n';
  import { fmt } from '#lib/utils/format';
  import type { ExamStats } from '#lib/analytics/stats';
  import type { GradingKeyConfig } from '#lib/db/schema';
  import { Card, StatStrip, type Stat } from '#lib/components/ui';
  import { gradeColorForPercentage, gradeColorVar } from '#lib/analytics/gradingKey';

  interface Props {
    stats: ExamStats;
    totalMaxPoints: number | null;
    gradingKey?: GradingKeyConfig | undefined;
  }

  let { stats, totalMaxPoints, gradingKey = undefined }: Props = $props();

  // Values that stand for a grade are tinted like the charts' bars. The darkest grades are lifted towards white, or dark green / dark red text is hard to read on the dark tiles.
  const LIFT: Record<string, string> = {
    'var(--color-grade-1)': 'color-mix(in srgb, var(--color-grade-1) 60%, white)',
    'var(--color-grade-6)': 'color-mix(in srgb, var(--color-grade-6) 60%, white)',
  };
  const textColor = (token: string | null) => (token ? (LIFT[token] ?? token) : '');
  const percentColor = (p: number | undefined) => textColor(p === undefined ? null : gradeColorForPercentage(p, gradingKey));
  let gradeAverageColor = $derived.by(() => {
    if (stats.gradeAverage === null) return '';
    const idx = stats.gradeBuckets.findIndex((b) => Number.parseFloat(b.grade) === Math.round(stats.gradeAverage ?? NaN));
    return idx < 0 ? '' : textColor(gradeColorVar(idx, stats.gradeBuckets.length));
  });

  const DASH = '–';
  const pct = (value: number | undefined) => (value === undefined ? DASH : $fmt.percent(value / 100, 1));
  const num = (value: number | null, min: number, max = min) =>
    value === null ? DASH : $fmt.number(value, { minimumFractionDigits: min, maximumFractionDigits: max });

  let plus = $derived(stats.borderline.filter((c) => c.side === '+').length);
  let minus = $derived(stats.borderline.length - plus);
  let items = $derived<Stat[]>([
    { label: $t('stats.cards.gradeAverage'), value: num(stats.gradeAverage, 2), info: $t('stats.cards.info.gradeAverage'), color: gradeAverageColor },
    { label: $t('stats.cards.passRate'), value: stats.passRate === null ? DASH : $fmt.percent(stats.passRate, 0), info: $t('stats.cards.info.passRate') },
    { label: $t('stats.cards.avgPoints'), value: num(stats.meanPoints, 0, 1), suffix: totalMaxPoints === null ? '' : `/${num(totalMaxPoints, 0, 1)}`, info: $t('stats.cards.info.avgPoints'), color: percentColor(stats.summary?.mean) },
    { label: $t('stats.cards.avgPercent'), value: pct(stats.summary?.mean), info: $t('stats.cards.info.avgPercent'), color: percentColor(stats.summary?.mean) },
    { label: $t('stats.cards.median'), value: pct(stats.summary?.median), info: $t('stats.cards.info.median'), color: percentColor(stats.summary?.median) },
    { label: $t('stats.cards.stdDev'), value: pct(stats.summary?.stdDev), info: $t('stats.cards.info.stdDev') },
    { label: $t('stats.cards.borderline'), value: `+${plus} / −${minus}`, info: $t('stats.cards.info.borderline') },
  ]);
</script>

<Card padded={false} class="@container mb-1.5">
  <StatStrip {items} topic="stats" columns="grid-cols-2 @xl:grid-cols-4 @5xl:grid-cols-7" />
</Card>

<p class="mb-4 text-xs text-muted">
  {$t('stats.cards.basis', { count: stats.results.length })}
</p>
