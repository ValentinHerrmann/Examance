<script lang="ts">
  import { t } from '#lib/i18n';
  import { fmt } from '#lib/utils/format';
  import { Alert, Card, StatStrip, type Stat } from '#lib/components/ui';

  interface Props {
    examsCount: number;
    totalSubmissionsCount: number;
    gradedSubmissionsCount: number;
    /** Mean percentage of every graded result, each against its own exam's maximum. */
    overallAvgPercent: number | null;
    flaggedCount: number;
  }

  let {
    examsCount,
    totalSubmissionsCount,
    gradedSubmissionsCount,
    overallAvgPercent,
    flaggedCount
  }: Props = $props();

  let items = $derived<Stat[]>([
    { label: $t('stats.kpi.totalExams'), value: $fmt.number(examsCount) },
    { label: $t('stats.kpi.submissionsProcessed'), value: $fmt.number(totalSubmissionsCount), note: $t('stats.kpi.gradedSuffix', { count: $fmt.number(gradedSubmissionsCount) }) },
    {
      label: $t('stats.kpi.avgScore'),
      value: overallAvgPercent === null ? $t('stats.kpi.avgScoreNA') : $fmt.percent(overallAvgPercent / 100, 0),
      note: overallAvgPercent === null ? $t('stats.kpi.avgScoreNoRecords') : $t('stats.kpi.avgScoreAcrossGraded'),
    },
    { label: $t('stats.kpi.flaggedExercises'), value: $fmt.number(flaggedCount), attention: flaggedCount > 0 },
  ]);
</script>

<Card padded={false} class="@container mb-6">
  <StatStrip {items} />
</Card>

{#if gradedSubmissionsCount === 0}
  <Alert class="mb-6">
    <strong>{$t('stats.kpi.noticeBannerLead')}</strong>
    {$t('stats.kpi.noticeBannerBody')}
  </Alert>
{/if}
