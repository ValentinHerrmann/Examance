<script lang="ts">
  import { errorText } from '#lib/utils/errorText';
  import { page } from '$app/state';
  import { onMount, untrack } from 'svelte';
  import { browser } from '$app/env';
  import { get } from 'svelte/store';
  import StatsPage from '#lib/components/stats/StatsPage.svelte';
  import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, GradingKeyConfig, SubmissionRecord, StudentRecord } from '#lib/db/schema';
  import GradingKeyPanel from '#lib/components/stats/GradingKeyPanel.svelte';
  import { loadExamEncrypted, loadExamExercisesEncrypted } from '#lib/db/dbEncryption';
  import { scoreRepository } from '#lib/repositories/scoreRepository';
  import { submissionRepository } from '#lib/repositories/submissionRepository';
  import { studentRepository } from '#lib/repositories/studentRepository';
  import { sessionStore, awaitSessionReady } from '#lib/stores/session';
  import { t, translate } from '#lib/i18n';
  import { moduleOn } from '#lib/modules/modules';
  import { summarizeExam, type ExamStats } from '#lib/analytics/stats';
  import { buildSubmissionMap } from '#lib/utils/studentLookup';
  import { buildGradeRows, computeExamResults, type ComputedResults } from '#lib/analytics/examResults';
  import { versionFairness, type VersionFairness } from '#lib/analytics/versionFairness';
  import VersionFairnessCard from '#lib/components/stats/VersionFairnessCard.svelte';
  import VersionTabs from '#lib/components/exam/VersionTabs.svelte';
  import { hasSeveralVersions, versionIdOf, versionsOf } from '#lib/exam/versions';
  import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
  import type { McGroup } from '#lib/db/dbEncryption';
  import { exportGradesToCsv } from '#lib/analytics/csvExport';
  import { assertNoUnconfirmedAgentScores, countUnconfirmedAgentScores } from '#lib/grading/agentSuggestions';
  import { snapshotRecords } from '#lib/analytics/statisticsSnapshot';
  import { statisticsRepository, type StoredStatistics } from '#lib/repositories/statisticsRepository';
  import { refreshStatistics } from '#lib/analytics/statisticsSync';
  import { ConfirmDialog } from '#lib/components/ui';
  import { createLoadGuard } from '#lib/utils/loadGuard';

  let examId = $derived(page.params.id || '');

  // Raw: records go to lib/analytics and the CSV export unchanged.
  let exam: ExamRecord | null = $state.raw(null);
  let exercises: ExerciseRecord[] = [];
  let submissions: SubmissionRecord[] = $state.raw([]);
  let students: StudentRecord[] = [];
  let scores: ExerciseScoreRecord[] = [];
  let showConfirmModal = $state(false);
  let exportError = $state("");
  // Open AI suggestions block the grade export (issue #361).
  let agentOpen = $state(0);
  let totalMaxPoints: number | null = $state(null);
  let stats: ExamStats | null = $state.raw(null);
  // Set when a read failed: the page shows it instead of the "nothing graded yet" text.
  let loadError = $state('');
  // The kept record shown when no results are left here (issue #238).
  let storedStats: StoredStatistics | null = $state.raw(null);
  let confirmDeleteStats = $state(false);
  let deleteStatsBusy = $state(false);
  let deleteStatsError = $state('');
  // Version filter and comparison (issues #339, #348); both only while the exam has several versions.
  const ALL_VERSIONS = '__all__';
  let versionFilter = $state(ALL_VERSIONS);
  let mcGroups: McGroup[] = [];
  let fairness: VersionFairness | null = $state.raw(null);
  /** Every version's results, for the export and the comparison; `stats` may be filtered to one version. */
  let computedAll: ComputedResults | null = null;
  /** The grading key last shown (the stored one or a preview), so a filter change keeps it. */
  let shownKey: GradingKeyConfig | undefined;
  let several = $derived(exam ? hasSeveralVersions(exam) : false);
  let shownSubmissions = $derived.by(() => {
    const current = exam;
    return current && versionFilter !== ALL_VERSIONS ? submissions.filter((s) => versionIdOf(s, current) === versionFilter) : submissions;
  });

  // Once per exam id: the reactive block and onMount can both fire on one visit.
  let loadedExamId = '';

  onMount(startLoad);

  function startLoad() {
    if (!examId || examId === loadedExamId) return;
    loadedExamId = examId;
    void loadStats(examId);
  }

  const loadGuard = createLoadGuard();

  async function loadStats(id: string) {
    const isStale = loadGuard.begin();
    // The previous exam goes at once: its statistics (and their delete) never show under this exam's URL.
    exam = null;
    stats = null;
    totalMaxPoints = null;
    exercises = [];
    submissions = [];
    students = [];
    scores = [];
    agentOpen = 0;
    storedStats = null;
    computedAll = null;
    fairness = null;
    mcGroups = [];
    versionFilter = ALL_VERSIONS;
    confirmDeleteStats = false;
    loadError = '';
    await awaitSessionReady();
    const key = get(sessionStore).sessionKey;
    if (!key || isStale()) return;

    try {
      const [loadedExam, loadedExercises, loadedSubmissions, loadedStudents, loadedScores] = await Promise.all([
        loadExamEncrypted(id, key),
        loadExamExercisesEncrypted(id, key),
        submissionRepository.getByExamId(id, key),
        studentRepository.getByExamId(id, key),
        scoreRepository.getByExamId(id, key),
      ]);
      if (isStale()) return;
      exam = loadedExam || null;
      exercises = loadedExercises;
      submissions = loadedSubmissions;
      students = loadedStudents;
      scores = loadedScores;
      agentOpen = countUnconfirmedAgentScores(loadedScores);
      // MC blocks count as one position in the comparison; only exams with several versions need them.
      if (exam && hasSeveralVersions(exam)) mcGroups = (await loadExamCompileContext(id, key).catch(() => null))?.allMcGroups ?? [];
      if (isStale()) return;
      if (recompute(exam?.gradingKey)?.results.length) {
        // Catches up a rebuild a closed tab never ran, so the kept record matches what is shown here.
        refreshStatistics(id).catch((err) => console.warn('Statistics not updated:', err));
      } else await useStoredStatistics(id, key, isStale);
    } catch (err) {
      if (isStale()) return;
      console.error('Failed to load exam statistics:', err);
      stats = null;
      submissions = [];
      loadError = translate('stats.page.loadFailed', { message: errorText(err) });
    }
  }

  /** No results here (purged, or kept in another browser): the anonymous record stands in, without students. */
  async function useStoredStatistics(id: string, key: CryptoKey, isStale: () => boolean) {
    // A failed read reaches loadError: "nothing graded" would be untrue when a record exists.
    const stored = await statisticsRepository.findByExam(id, key);
    if (!stored || isStale()) return;
    const records = snapshotRecords(stored.snapshot);
    storedStats = stored;
    if (!exercises.length) exercises = records.exercises;
    submissions = records.submissions;
    scores = records.scores;
    students = [];
    recompute(exam?.gradingKey);
  }

  async function deleteStoredStatistics() {
    if (!storedStats) return;
    deleteStatsBusy = true;
    deleteStatsError = '';
    try {
      await statisticsRepository.delete(storedStats.id);
      confirmDeleteStats = false;
      loadedExamId = '';
      startLoad();
    } catch (err) {
      deleteStatsError = translate('stats.page.deleteStatisticsFailed', { message: errorText(err) });
    } finally {
      deleteStatsBusy = false;
    }
  }

  /** Statistics under a grading key: the stored one, or the one being edited (issue #212). */
  function recompute(gradingKey: GradingKeyConfig | undefined): ExamStats | null {
    shownKey = gradingKey;
    const keyed = exam && gradingKey ? { ...exam, gradingKey } : exam;
    const computed = computeExamResults(keyed, exercises, submissions, scores);
    computedAll = computed;
    fairness = keyed && hasSeveralVersions(keyed) ? versionFairness(keyed, exercises, mcGroups, computed.stats.results, scores) : null;
    const filtered = versionFilter !== ALL_VERSIONS;
    totalMaxPoints = filtered ? (computed.maxPointsByVersion?.get(versionFilter) ?? computed.totalMaxPoints) : computed.totalMaxPoints;
    stats = filtered ? summarizeExam(computed.stats.results.filter((r) => r.versionId === versionFilter), keyed?.gradingKey) : computed.stats;
    return computed.stats;
  }

  function filterVersion(id: string) {
    versionFilter = id;
    recompute(shownKey);
  }

  async function confirmAndExport() {
    showConfirmModal = false;
    const key = get(sessionStore).sessionKey;
    if (!computedAll) return;
    exportError = "";
    try {
      assertNoUnconfirmedAgentScores(scores);
      // Every student, whatever the filter shows: the file has a version column instead.
      const rows = buildGradeRows(exam, students, await buildSubmissionMap(submissions, students), computedAll);
      await exportGradesToCsv(examId, exam ?? {}, rows, key);
    } catch (err) {
      exportError = translate("stats.page.exportFailed", { message: errorText(err) });
    }
  }

  $effect.pre(() => {
    if (browser && examId && $sessionStore.sessionKey) untrack(startLoad);
  });
</script>

{#snippet versionTabs()}
  {#if exam}
    <VersionTabs versions={versionsOf(exam)} value={versionFilter} onChange={filterVersion} allId={ALL_VERSIONS} />
  {/if}
{/snippet}
{#snippet fairnessCard()}
  {#if fairness}<VersionFairnessCard {fairness} />{/if}
{/snippet}

<StatsPage
  {exam}
  {stats}
  problemsHref={$moduleOn('analytics') ? '/analytics#exercise-quality' : undefined}
  {loadError}
  {totalMaxPoints}
  submissionCount={shownSubmissions.length}
  submissionIds={shownSubmissions.map((s) => s.id)}
  {showConfirmModal}
  onOpenExport={() => (showConfirmModal = true)}
  onConfirmExport={confirmAndExport}
  onCancelExport={() => (showConfirmModal = false)}
  statsOnly={storedStats !== null}
  exportBlocked={agentOpen > 0 ? $t('grading.agent.releaseBlocked', { count: agentOpen }) : ''}
  {exportError}
  onDeleteStatistics={() => (confirmDeleteStats = true)}
  versionFilter={several && exam ? versionTabs : undefined}
  versionFairness={fairness ? fairnessCard : undefined}
>
  {#snippet gradingKeyPanel()}
    {#if exam}
      <GradingKeyPanel {exam} onPreview={(key) => recompute(key)} onSaved={(updated) => { if (exam?.id === updated.id) exam = updated; }} />
    {/if}
  {/snippet}
</StatsPage>

<ConfirmDialog
  open={confirmDeleteStats}
  title={$t('stats.page.deleteStatisticsTitle')}
  message={$t('stats.page.deleteStatisticsBody')}
  confirmText={$t('stats.page.deleteStatistics')}
  cancelText={$t('common.cancel')}
  severity="danger"
  busy={deleteStatsBusy}
  error={deleteStatsError}
  onConfirm={deleteStoredStatistics}
  onCancel={() => (confirmDeleteStats = false)}
/>
