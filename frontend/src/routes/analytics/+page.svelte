<script lang="ts">
  import { errorText } from '#lib/utils/errorText';
  import LazyExerciseEditorModal from "#lib/components/exercises/LazyExerciseEditorModal.svelte";
  import { t, translate } from '#lib/i18n';
  import { onMount, tick, untrack } from 'svelte';
  import { faChartColumn } from '@fortawesome/free-solid-svg-icons';
  import { page } from '$app/state';
  import { browser } from '$app/env';
  import { goto } from '$app/navigation';
  import { get } from 'svelte/store';
  import { sessionStore, isUnlocked, awaitSessionReady } from '#lib/stores/session';
  import type { ExamRecord, ExerciseRecord, SubmissionRecord } from '#lib/db/schema';
  import { loadExamsEncrypted, loadExercisesEncrypted, loadExamExercisesEncrypted } from '#lib/db/dbEncryption';
  import { scoreRepository } from '#lib/repositories/scoreRepository';
  import { submissionRepository } from '#lib/repositories/submissionRepository';
  import type { ExercisePerformance, VariantGroupComparison } from '#lib/analytics/analyticsTypes';
  import { aggregateExercises } from '#lib/analytics/exerciseQuality';
  import {
    calculateOverallScoreDistribution,
    type OverallScoreDistribution,
  } from '#lib/analytics/overallScores';
  import { maxPointsByVersion } from '#lib/analytics/examResults';
  import { versionIdOf } from '#lib/exam/versions';
  import AnalyticsStateBanner from '#lib/components/analytics/AnalyticsStateBanner.svelte';
  import KpiSummaryBar from '#lib/components/analytics/KpiSummaryBar.svelte';
  import OverallScoreHistogram from '#lib/components/analytics/OverallScoreHistogram.svelte';
  import VariantFairnessTable from '#lib/components/analytics/VariantFairnessTable.svelte';
  import ExerciseQualityTable from '#lib/components/analytics/ExerciseQualityTable.svelte';
  import { Alert, Button, Card, ConfirmDialog, EmptyState, PageShell, PageHeader, actionIcons } from '#lib/components/ui';
  import { mergeKeptStatistics } from '#lib/analytics/keptStatistics';
  import { statisticsRepository, type StoredStatistics } from '#lib/repositories/statisticsRepository';

  const QUALITY_ID = 'exercise-quality';
  let isInitializing = $state(true);
  // A failed read must not render as "no data": the page shows only this instead of zeroed charts.
  let loadError = $state('');
  let activeLoadPromise: Promise<void> | null = null;
  let pendingReload = false;
  let exams: ExamRecord[] = $state.raw([]);
  let exerciseRecords = new Map<string, ExerciseRecord>();
  let editEx: ExerciseRecord | null = $state.raw(null);
  let exerciseStats: ExercisePerformance[] = $state.raw([]);
  let variantGroups: VariantGroupComparison[] = $state.raw([]);
  let totalSubmissionsCount = $state(0);
  let gradedSubmissionsCount = $state(0);
  let scoreDistribution: OverallScoreDistribution | null = $state.raw(null);
  let showAllExercises = $state(false);
  let showAllVariants = $state(false);
  let retrying = $state(false);
  let content: HTMLElement | undefined = $state();
  // Kept statistics records (issue #238): exams counted without results here, and records of deleted exams.
  let statsOnlyCount = $state(0);
  let deletedExams: StoredStatistics[] = $state.raw([]);
  let deletingStats: StoredStatistics | null = $state.raw(null);
  let deleteStatsBusy = $state(false);
  let deleteStatsError = $state('');
  let maxPointsByRecord = new Map<string, Map<string, number>>();
  // Each live exam's exercise list, read once per load and shared by the join and the score maxima.
  let exercisesByExam = new Map<string, ExerciseRecord[]>();
  let keptLoadError = $state('');

  let displayedExerciseStats = $derived(showAllExercises
    ? exerciseStats
    : exerciseStats.filter((e) => e.avgScorePercent !== null));

  let displayedVariantGroups = $derived(showAllVariants
    ? variantGroups
    : variantGroups.filter((g) => g.variants.some((v) => v.avgScorePercent !== null)));

  // The load itself runs from the `$effect.pre` keyed on the session key; this only sends a locked tab to the unlock page.
  onMount(async () => {
    await awaitSessionReady();
    if (!get(isUnlocked)) {
      isInitializing = false;
      await goto("/unlock");
    }
  });

  async function triggerAnalyticsLoad() {
    if (activeLoadPromise) {
      pendingReload = true;
      await activeLoadPromise;
      if (pendingReload) {
        pendingReload = false;
        return triggerAnalyticsLoad();
      }
      return;
    }

    activeLoadPromise = (async () => {
      try {
        await loadAnalytics();
      } finally {
        activeLoadPromise = null;
        const first = isInitializing;
        isInitializing = false;
        if (first) void revealLinkedSection();
      }
    })();

    await activeLoadPromise;
  }

  // The old error stays up until a load succeeds, so a retry never flashes empty figures.
  async function loadAnalytics() {
    try {
      const key = get(sessionStore).sessionKey;
      const liveExams = await loadExamsEncrypted(key);

    const repoExercises = await loadExercisesEncrypted(key);
    // Exam links through the repository, never the local mirror, which is empty in a fresh or just unlocked tab.
    exercisesByExam = new Map(
      await Promise.all(liveExams.map(async (exam) => [exam.id, await loadExamExercisesEncrypted(exam.id, key)] as const)),
    );
    const liveLinks = [...exercisesByExam].flatMap(([examId, list]) => list.map((ex) => ({ examId, exerciseId: ex.id })));

    const exerciseMap = new Map<string, ExerciseRecord>();
    repoExercises.forEach((ex) => exerciseMap.set(ex.id, ex));
    for (const ex of [...exercisesByExam.values()].flat()) {
      if (!exerciseMap.has(ex.id) || ex.exerciseGroupId || ex.variantKey) {
        exerciseMap.set(ex.id, { ...exerciseMap.get(ex.id), ...ex });
      }
    }
    const liveSubmissions = await submissionRepository.getAll(key, liveExams);
    // Through the repository, so server mode sees its own rows rather than an empty local cache that lockSession() wiped.
    const liveScores = await scoreRepository.getAll(
      liveExams.map((e) => e.id),
      key,
    );
    let stored: StoredStatistics[] = [];
    keptLoadError = '';
    try {
      stored = await statisticsRepository.list(key);
    } catch (err) {
      // Live results still make a correct page, but it must say that the kept records are missing.
      keptLoadError = translate('stats.analyticsPage.keptLoadFailed', { message: errorText(err) });
    }
    const merged = mergeKeptStatistics(
      { exams: liveExams, exercises: Array.from(exerciseMap.values()), examExercises: liveLinks, submissions: liveSubmissions, scores: liveScores },
      stored,
    );
    exams = merged.exams;
    statsOnlyCount = merged.statsOnlyExamIds.size;
    deletedExams = merged.deletedExams;
    maxPointsByRecord = merged.maxPointsByExam;
    const allExercises = merged.exercises;
    exerciseRecords = exerciseMap;
    const allExamExercises = merged.examExercises;
    const allSubmissions = merged.submissions;
    const allScores = merged.scores;

    totalSubmissionsCount = allSubmissions.length;

    const gradedSubmissions = allSubmissions.filter(
      (s) => typeof s.totalScore === 'number' && !isNaN(s.totalScore)
    );
    gradedSubmissionsCount = gradedSubmissions.length;

    const deletedIds = new Set(merged.deletedExams.map((r) => r.examId));
    ({ exerciseStats, variantGroups } = aggregateExercises({
      exams,
      deletedExamIds: deletedIds,
      exercises: allExercises,
      examExercises: allExamExercises,
      scores: allScores,
      gradedSubmissionIds: new Set(gradedSubmissions.map((sub) => sub.id)),
      // Only real exercises open in the editor; record-only stand-ins carry no content to edit.
      openable: exerciseMap,
    }));

    scoreDistribution = await loadScoreDistribution(allSubmissions, key);
    loadError = '';
  } catch (err) {
    console.error('Failed to load analytics:', err);
    loadError = translate('stats.analyticsPage.loadFailed', { message: errorText(err) });
  }
}

  // Maxima come from the per-exam exercise list the exam statistics use, so both views share one 100 %; each submission is out of its own version's maximum (issues #339, #348), never the sum over every version's links.
  async function loadScoreDistribution(submissions: SubmissionRecord[], key: CryptoKey | null) {
    const examById = new Map(exams.map((e) => [e.id, e]));
    const gradedExamIds = new Set(
      submissions.filter((s) => typeof s.totalScore === 'number' && examById.has(s.examId)).map((s) => s.examId),
    );
    const maxPointsByExam = new Map<string, Map<string, number>>();
    await Promise.all(
      [...gradedExamIds].map(async (examId) => {
        const kept = maxPointsByRecord.get(examId);
        const exam = examById.get(examId);
        if (kept) maxPointsByExam.set(examId, kept);
        else if (exam) maxPointsByExam.set(examId, maxPointsByVersion(exam, exercisesByExam.get(examId) ?? (await loadExamExercisesEncrypted(examId, key))));
      }),
    );
    return calculateOverallScoreDistribution(submissions, (s) => {
      const byVersion = maxPointsByExam.get(s.examId);
      const exam = examById.get(s.examId);
      if (!byVersion || !exam) return undefined;
      // A v1 record knows only one maximum, under its own exam id.
      return byVersion.get(versionIdOf(s, exam)) ?? (byVersion.size === 1 ? [...byVersion.values()][0] : undefined);
    });
  }

  /** The table renders only after the load, so a link to it has to be followed by hand. */
  async function revealLinkedSection() {
    await tick();
    const target = page.url.hash === `#${QUALITY_ID}` ? document.getElementById(QUALITY_ID) : null;
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }

  async function retry() {
    retrying = true;
    await triggerAnalyticsLoad();
    retrying = false;
    // The retry button is gone with the error; keep the focus on what replaced it.
    if (!loadError) {
      await tick();
      content?.focus({ preventScroll: true });
    }
  }

  async function deleteKeptStatistics() {
    if (!deletingStats) return;
    deleteStatsBusy = true;
    deleteStatsError = '';
    try {
      await statisticsRepository.delete(deletingStats.id);
      deletingStats = null;
      await triggerAnalyticsLoad();
    } catch (err) {
      deleteStatsError = translate('stats.page.deleteStatisticsFailed', { message: errorText(err) });
    } finally {
      deleteStatsBusy = false;
    }
  }

  // Keyed on the key's identity only, so other session-store emissions do not reload the page.
  const loadKey = $derived(browser && $isUnlocked ? $sessionStore.sessionKey : null);
  $effect.pre(() => {
    const key = loadKey;
    if (key) untrack(() => triggerAnalyticsLoad());
  });
</script>

<PageShell width="full">
  <PageHeader
    level="h1"
    title={$t('stats.analyticsPage.heading')}
    helpTopic="analytics"
  />

  {#if isInitializing}
    <AnalyticsStateBanner variant="loading" />
  {:else if !$isUnlocked}
    <AnalyticsStateBanner variant="locked" />
  {:else if loadError}
    <Alert severity="danger">
      {loadError}
      {#snippet actions()}
        <Button variant="outlined" severity="secondary" size="sm" loading={retrying} onClick={retry}>{$t('common.retry')}</Button>
      {/snippet}
    </Alert>
  {:else}
    {@const flaggedCount = exerciseStats.filter((e) => e.flaggedProblematic).length}
    <div bind:this={content} tabindex="-1" class="min-w-0 focus-landing">
      <KpiSummaryBar
        examsCount={exams.length}
        {totalSubmissionsCount}
        {gradedSubmissionsCount}
        overallAvgPercent={scoreDistribution?.stats.summary?.mean ?? null}
        {flaggedCount}
        flaggedHref={flaggedCount > 0 ? `#${QUALITY_ID}` : undefined}
      />

      {#if keptLoadError}
        <Alert severity="warning" class="mb-6">{keptLoadError}</Alert>
      {/if}
      {#if statsOnlyCount > 0}
        <Alert severity="info" class="mb-6" title={$t('stats.analyticsPage.statsOnlyTitle')}>
          {$t('stats.analyticsPage.statsOnlyBody', { count: statsOnlyCount })}
        </Alert>
      {/if}

      {#if gradedSubmissionsCount === 0}
        <Card>
          <EmptyState icon={faChartColumn} title={$t('stats.analyticsPage.emptyTitle')} description={$t('stats.analyticsPage.emptyBody')}>
            {#snippet actions()}
              <Button href="/exams">{$t('stats.analyticsPage.toExams')}</Button>
            {/snippet}
          </EmptyState>
        </Card>
      {:else}
        <div class="flex min-w-0 flex-col gap-6">
          <section id={QUALITY_ID} tabindex="-1" class="min-w-0 focus-landing">
            <ExerciseQualityTable
              {exerciseStats}
              {displayedExerciseStats}
              examsCount={exams.length}
              bind:showAll={showAllExercises}
              onOpenExercise={(id) => (editEx = exerciseRecords.get(id) ?? null)}
            />
          </section>
          <VariantFairnessTable
            {variantGroups}
            {displayedVariantGroups}
            bind:showAll={showAllVariants}
            onOpenExercise={(id) => (editEx = exerciseRecords.get(id) ?? null)}
          />
          <OverallScoreHistogram distribution={scoreDistribution} />
        </div>
      {/if}

      {#if deletedExams.length > 0}
        <Card class="mt-6">
          <h2 class="mb-3 text-lg font-semibold">{$t('stats.analyticsPage.deletedExamsTitle')}</h2>
          <ul class="divide-y divide-line">
            {#each deletedExams as record (record.id)}
              <li class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <span class="min-w-0 flex-1 truncate">{record.snapshot.exam.title || record.snapshot.exam.testart || record.examId}</span>
                {#if record.snapshot.exam.datum}<span class="text-sm text-muted">{record.snapshot.exam.datum}</span>{/if}
                <span class="rounded-md bg-surface-sunken px-2 py-0.5 text-xs text-muted">{$t('stats.analyticsPage.deletedExamBadge')}</span>
                <Button size="sm" variant="outlined" severity="danger" icon={actionIcons.delete} onClick={() => { deleteStatsError = ''; deletingStats = record; }}>
                  {$t('stats.analyticsPage.deleteStatistics')}
                </Button>
              </li>
            {/each}
          </ul>
        </Card>
      {/if}
    </div>
  {/if}
</PageShell>

<ConfirmDialog
  open={deletingStats !== null}
  title={$t('stats.page.deleteStatisticsTitle')}
  message={$t('stats.page.deleteStatisticsBody')}
  confirmText={$t('stats.page.deleteStatistics')}
  cancelText={$t('common.cancel')}
  severity="danger"
  busy={deleteStatsBusy}
  error={deleteStatsError}
  onConfirm={deleteKeptStatistics}
  onCancel={() => (deletingStats = null)}
/>

{#if editEx}
  <LazyExerciseEditorModal exercise={editEx} onClose={() => (editEx = null)} onSave={() => triggerAnalyticsLoad()} />
{/if}
