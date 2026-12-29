<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t, type TranslationKey } from '#lib/i18n';
  import { fmt } from '#lib/utils/format';
  import type { ExamRecord } from '#lib/db/schema';
  import type { ExamStats } from '#lib/analytics/stats';
  import { Alert, PageShell, PageHeader, Button, Card, ConfirmDialog, actionIcons } from '#lib/components/ui';
  import StatsCards from './StatsCards.svelte';
  import BorderlineCases from './BorderlineCases.svelte';
  import ChartCard from './ChartCard.svelte';
  import { binColumns, gradeColumns } from './chartColumns';
  import { buildGradeChartModel } from '#lib/analytics/gradeChartModel';

  interface Props {
    exam: ExamRecord | null;
    stats: ExamStats | null;
    /** A failed read: shown in place of the "nothing graded yet" text, which would be untrue. */
    loadError?: string;
    totalMaxPoints: number | null;
    submissionCount: number;
    /** Submission ids in grading-view order, for the borderline list's links. */
    submissionIds: string[];
    showConfirmModal: boolean;
    onOpenExport: () => void;
    onConfirmExport: () => void;
    onCancelExport: () => void;
    /** The grading-key editor, shown under the heading (issue #212). */
    gradingKeyPanel?: Snippet;
    /** Shown from the kept statistics record (issue #238): no students behind the numbers, so no export and no borderline links. */
    statsOnly?: boolean;
    /** Why the grade export is greyed out (open AI suggestions, issue #361); shown under the header. */
    exportBlocked?: string;
    /** Why the last grade export failed. */
    exportError?: string;
    onDeleteStatistics?: () => void;
    /** Where the exercises needing attention across exams are listed; unset while the analytics module is off. */
    problemsHref?: string;
    /** Version tabs above the numbers (issues #339, #348); only passed while the exam has several versions. */
    versionFilter?: Snippet;
    /** The comparison of the versions, under the charts. */
    versionFairness?: Snippet;
  }

  let {
    exam,
    stats,
    loadError = '',
    totalMaxPoints,
    submissionCount,
    submissionIds,
    showConfirmModal,
    onOpenExport,
    onConfirmExport,
    onCancelExport,
    gradingKeyPanel,
    statsOnly = false,
    exportBlocked = '',
    exportError = '',
    onDeleteStatistics,
    problemsHref = undefined,
    versionFilter,
    versionFairness
  }: Props = $props();

  const PRESETS: Record<string, TranslationKey> = {
    linear_50: 'stats.gradeDistribution.presets.linear50',
    linear_40: 'stats.gradeDistribution.presets.linear40',
    even_split: 'stats.gradeDistribution.presets.evenSplit',
  };
  let preset: TranslationKey = $derived(exam?.gradingKey
    ? (PRESETS[exam.gradingKey.preset] ?? 'stats.gradeDistribution.presets.custom')
    : 'stats.gradeDistribution.presets.standard');

  const num = (v: number) => $fmt.number(v, { maximumFractionDigits: 2 });
  let grades = $derived(gradeColumns(stats?.gradeBuckets ?? [], num, $fmt.percent, stats?.borderline ?? []));
  let bins = $derived(binColumns(stats?.bins ?? [], num));
  let combined = $derived(buildGradeChartModel(stats, { t: $t, fmt: $fmt }));

  let provisional = $derived((stats?.results ?? []).some((r) => !r.isComplete));
  let histogramSubtitle = $derived(stats
    ? stats.binWidth === null
      ? $t('stats.submissionHistogram.subtitleUneven')
      : $t('stats.submissionHistogram.subtitle', { step: num(stats.binWidth) })
    : '');

  let graded = $derived(stats?.results.length ?? 0);
  let full = $derived(stats?.results.filter((r) => r.isComplete).length ?? 0);
</script>

<PageShell width="fluid">
  <PageHeader title={$t('stats.page.title')} context={exam?.title || undefined}>
    {#snippet actions()}
      {#if problemsHref}
        <Button variant="outlined" severity="secondary" href={problemsHref}>{$t('stats.page.problemExercises')}</Button>
      {/if}
      {#if statsOnly && onDeleteStatistics}
        <Button variant="outlined" severity="danger" icon={actionIcons.delete} onClick={onDeleteStatistics}>{$t('stats.page.deleteStatistics')}</Button>
      {:else if !loadError}
        <Button variant="outlined" severity="secondary" icon={actionIcons.download} disabled={!!exportBlocked} title={exportBlocked || undefined} onClick={onOpenExport}><span class="sm:hidden" aria-hidden="true">CSV</span><span class="sr-only sm:not-sr-only">{$t('stats.page.exportButton')}</span></Button>
      {/if}
    {/snippet}
  </PageHeader>
  {#if versionFilter}<div class="mb-4 min-w-0">{@render versionFilter()}</div>{/if}

  {#if exportBlocked}<Alert severity="warning" class="mb-4">{exportBlocked}</Alert>{/if}
  {#if exportError}<Alert severity="danger" class="mb-4">{exportError}</Alert>{/if}
  {#if statsOnly}
    <Alert severity="info" class="mb-4">{$t('stats.page.statsOnly')}</Alert>
  {:else if submissionCount > 0 && (graded > full || submissionCount > graded)}
    <!-- Everything graded: the line under the figures already says how many. -->
    <div class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
      <span>{$t('stats.page.statusBanner', { graded, total: submissionCount })}</span>
      {#if graded > full}
        <span class="text-warning-fg">
          {$t('stats.page.partialIndicator', { partial: graded - full, full })}
        </span>
      {/if}
      {#if submissionCount > graded}
        <span class="text-muted">
          {$t('stats.page.pendingIndicator', { pending: submissionCount - graded })}
        </span>
      {/if}
    </div>
  {/if}

  {#if stats?.summary}<StatsCards {stats} {totalMaxPoints} gradingKey={exam?.gradingKey} />{/if}
  <!-- From xl the grading key stands beside the main chart and what follows it; below, it comes right after that chart. Its panel holds unsaved edits, so it is rendered once, outside every branch. -->
  <div class="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] xl:gap-6">
    {#if stats?.summary}
      <ChartCard
        title={$t('stats.combined.title')}
        hint={$t('stats.combined.subtitle')}
        domain={100}
        plotHeight={260}
        layers={combined.layers}
        markers={combined.markers}
        spans={combined.spans}
        curve={combined.curve}
        axisLabel={$t('stats.submissionHistogram.axisLabel')}
        examTitle={exam?.title ?? ''}
        {exam}
        fileName="noten_prozentverteilung"
      >
        {#if combined.markers.length}
          <p class="mt-2 text-xs text-muted">{$t('stats.combined.markers.legend')}</p>
        {/if}
      </ChartCard>
    {:else if loadError}
      <Alert severity="danger">{loadError}</Alert>
    {:else}
      <Card class="text-sm text-muted">{$t('stats.page.emptyStats')}</Card>
    {/if}
    {#if gradingKeyPanel}<div class="min-w-0 xl:row-span-2">{@render gradingKeyPanel()}</div>{/if}
    {#if stats?.summary}
      <div class="@container min-w-0">
      <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2 xl:gap-6">
      {#if !statsOnly}
        <BorderlineCases class="@3xl:col-span-2" cases={stats.borderline} examId={exam?.id ?? ''} {submissionIds} />
      {/if}
      <ChartCard
        title={$t('stats.gradeDistribution.title')}
        subtitle="{$t('stats.gradeDistribution.gradingKeyPrefix')} {$t(preset)}"
        domain={grades.length}
        layers={[{ columns: grades, fill: 0.72, labels: 'axis', values: true }]}
        axisLabel={$t('stats.gradeDistribution.axisLabel')}
        examTitle={exam?.title ?? ''}
        {exam}
        fileName="notenverteilung"
      >
        {#if stats.borderline.length > 0}
          <p class="mt-2 text-xs text-muted">{$t('stats.gradeDistribution.borderlineLegend')}</p>
        {/if}
      </ChartCard>
      <ChartCard
        title={$t('stats.submissionHistogram.title')}
        subtitle={histogramSubtitle}
        domain={100}
        layers={[{ columns: bins, fill: 0.72, labels: 'axis', values: true }]}
        axisLabel={$t('stats.submissionHistogram.axisLabel')}
        examTitle={exam?.title ?? ''}
        {exam}
        fileName="prozentverteilung"
      />
      </div>
      </div>
    {/if}
  </div>
  {#if stats?.summary && provisional}
    <p class="mt-2 flex items-center gap-2 text-xs text-muted">
      <span class="inline-block h-2 w-4 rounded-sm bg-content opacity-70"></span>
      {$t('stats.gradeDistribution.provisionalLegend')}
    </p>
  {/if}
  {#if versionFairness && !loadError}<div class="mt-6 min-w-0">{@render versionFairness()}</div>{/if}
</PageShell>

<ConfirmDialog
  open={showConfirmModal}
  role="dialog"
  title={$t('stats.exportModal.title')}
  message={$t('stats.exportModal.body')}
  confirmText={$t('stats.exportModal.confirmButton')}
  cancelText={$t('common.cancel')}
  onConfirm={onConfirmExport}
  onCancel={onCancelExport}
/>
