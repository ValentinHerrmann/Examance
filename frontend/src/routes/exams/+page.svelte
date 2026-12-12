<script lang="ts">
  import { isUnlocked, sessionStore, awaitSessionReady } from '#lib/stores/session';
  import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
  import { saveExamEncrypted } from '#lib/db/dbEncryption';
  import { importArchiveInteractively } from '#lib/services/archiveService';
  import { IMPORT_ACCEPT } from '#lib/archive/format';
  import { checkRetention, type RetentionCheckResult } from '#lib/gdpr/retention';
  import { onMount, untrack } from 'svelte';
  import { get } from 'svelte/store';

  import { examRepository } from '#lib/repositories/examRepository';
  import { exerciseRepository } from '#lib/repositories/exerciseRepository';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { t, translate } from '#lib/i18n';
  import { loadExamOverview, scheduleExamMirror } from '#lib/services/examSync';
  import { loadResultCounts } from '#lib/exam/examCounts';
  import type { ExamStats } from '#lib/utils/examStats';
  import { createExpandSet } from '#lib/utils/expandSet';
  import { createLazyMap } from '#lib/utils/lazyMap';
  import { loadExamLogoPreview, type ExamLogoPreview } from '#lib/latex/logo';
  import { countActiveFilters, facetOptions, filterSections, matchesQuery, uniqueSorted } from '#lib/utils/listFilter';
  import { EXAM_SORT_KEYS, SORT_STORAGE, loadSort, saveSort, sortExams } from '#lib/utils/listSort';
  import { faCodePullRequest, faFileLines, faPlus, faShareNodes, faUpload } from '@fortawesome/free-solid-svg-icons';

  import DashboardSessionState from '#lib/components/dashboard/DashboardSessionState.svelte';
  import RetentionModal from '#lib/components/dashboard/RetentionModal.svelte';
  import OnboardingEmptyState from '#lib/components/dashboard/OnboardingEmptyState.svelte';
  import ExamBulkActions from '#lib/components/dashboard/ExamBulkActions.svelte';
  import { Selection } from '#lib/utils/selection.svelte';
  import ListFilterPanel from '#lib/components/common/ListFilterPanel.svelte';
  import ExamList from '#lib/components/dashboard/ExamList.svelte';
  import { Alert, Button, FilterLayout, PageHeader, PageShell, SelectionToolbar, Tabs, actionIcons } from '#lib/components/ui';
  import ExamShareFlow from '#lib/components/exam/ExamShareFlow.svelte';
  import ExamProposals from '#lib/components/exam/ExamProposals.svelte';
  import SharedExamList from '#lib/components/dashboard/SharedExamList.svelte';
  import SharingMenu from '#lib/components/sharing/SharingMenu.svelte';
  import SharingPauseBanner from '#lib/components/sharing/SharingPauseBanner.svelte';
  import { toggleSharingPause } from '#lib/sharing/sharingPause';
  import { examSyncStatus, type ExamSyncStatus } from '#lib/api/examSharing';
  import { capabilitiesStore, featuresStore } from '#lib/stores/capabilities';
  import PreviewHost from '#lib/components/common/PreviewHost.svelte';
  import { createPreviewFlow } from '#lib/stores/previewFlow';
  import { compileExamPreview, getCurrentExamPreview } from '#lib/exam/examPreview';
  import { examReportFiles } from '#lib/layout-report/collect';
  import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
  import { buildExamItems } from '#lib/exam/examContext';

  let exams: ExamRecord[] = $state.raw([]);
  let duplicatingExamId: string | null = $state(null);
  let duplicateError = $state('');
  let flagError = $state('');
  /** Set when the server refused the exam list, so the view can say so. */
  let examsLoadFailed = $state(false);
  // The submission read failed: the per-exam figures are unknown, which is not "no submissions".
  let statsLoadFailed = $state(false);
  let examStatsMap = $state.raw(new Map<string, ExamStats>());
  // Students per exam for the cards' progress row; empty when the read failed (`statsKnown` then leaves the figures out).
  let studentCounts = $state.raw(new Map<string, number>());
  let isImporting = $state(false);
  let importStatus = $state('');
  let isInitializing = $state(true);
  let expiredExam: { exam: ExamRecord; check: RetentionCheckResult } | null = $state.raw(null);

  let searchQuery = $state('');
  let selectedGradeFilter = $state('ALL');
  let selectedSubjectFilter = $state('ALL');
  let selectedTestartFilter = $state('ALL');
  let selectedTopicFilter = $state('ALL');
  let sortKey = $state<string>(loadSort(SORT_STORAGE.exams, EXAM_SORT_KEYS, 'newest'));

  /** Exercises per expanded exam, fetched on first expand and dropped on refresh. */
  const exerciseMap = createLazyMap<ExerciseRecord[]>((examId) =>
    exerciseRepository.getByExamId(examId, get(sessionStore).sessionKey)
  );

  // Badge on the mobile filter button, so an active filter is visible without opening the drawer.
  let activeFilterCount = $derived(countActiveFilters(searchQuery, selectedGradeFilter, selectedSubjectFilter, selectedTestartFilter, selectedTopicFilter));

  let fileInput: HTMLInputElement | undefined = $state();

  /** The header logo each expanded exam prints, loaded with its exercises. */
  const logoMap = createLazyMap<ExamLogoPreview>(loadExamLogoPreview);

  // Which exam rows are expanded (the list is collapsibles, like the exercise library).
  const expandedExams = createExpandSet((examId) => {
    exerciseMap.ensure(examId);
    logoMap.ensure(examId);
  });

  /** Set while a re-fetch is running; the list stays visible and is marked busy. */
  let isRefreshing = $state(false);
  let refreshAgain = false;

  let bulkActions: ExamBulkActions | undefined = $state();

  // Sharing (issue #251): other accounts' exams and proposals in their own tabs; own forks know whether their original changed.
  let view = $state<'own' | 'shared' | 'proposals'>('own');
  let sharingEnabled = $derived($featuresStore.exercise_sharing === true);
  let sharingPaused = $derived($capabilitiesStore?.sharingPaused === true);
  let activeView = $derived(sharingEnabled ? view : 'own');
  let syncMap = $state.raw(new Map<string, ExamSyncStatus>());
  let shareFlow: ExamShareFlow | undefined = $state();
  let proposals: ExamProposals | undefined = $state();
  let pendingProposals = $state(0);
  let proposalsByExam = $state.raw(new Map<string, number>());
  let pauseBusy = $state(false);
  let pauseError = $state('');
  let listSharing = $derived(
    sharingEnabled
      ? {
          canShare: !sharingPaused,
          syncOf: (id: string) => syncMap.get(id),
          onShare: (exam: ExamRecord, shared: boolean) => shareFlow?.share([exam], shared),
          onUpdate: (exam: ExamRecord) => shareFlow?.update(exam),
          onPropose: (exam: ExamRecord) => shareFlow?.propose(exam),
          onUnlink: (exam: ExamRecord) => shareFlow?.unlink(exam),
          pendingOf: (id: string) => proposalsByExam.get(id) ?? 0,
          onOpenProposals: (exam: ExamRecord) => switchView('proposals', exam),
        }
      : undefined,
  );
  // Checkbox selection over the shown exams (issue #261).
  const selection = new Selection();

  let availableGrades = $derived(uniqueSorted(exams, (e) => e.grade));
  let availableSubjects = $derived(uniqueSorted(exams, (e) => e.fach));
  let availableTopics = $derived(uniqueSorted(exams, (e) => e.topic));
  // Everything but the testart pills' own filter, so their counts follow the other filters.
  let examsBeforeTestart = $derived(exams.filter(
    (e) =>
      (selectedGradeFilter === 'ALL' ||
        e.grade === selectedGradeFilter ||
        (!e.grade && e.klasse === selectedGradeFilter)) &&
      (selectedSubjectFilter === 'ALL' || e.fach === selectedSubjectFilter) &&
      (selectedTopicFilter === 'ALL' || e.topic === selectedTopicFilter) &&
      matchesQuery(searchQuery, e.title, e.grade, e.klasse, e.fach, e.testart, e.topic)
  ));
  let testartOptions = $derived(facetOptions(examsBeforeTestart, (e) => e.testart, selectedTestartFilter));
  let filteredExams = $derived(
    sortExams(
      selectedTestartFilter === 'ALL' ? examsBeforeTestart : examsBeforeTestart.filter((e) => e.testart === selectedTestartFilter),
      sortKey
    )
  );
  let sortOptions = $derived(
    EXAM_SORT_KEYS.map((value) => ({ value, label: $t(`common.sort.${value}`) }))
  );
  let filterRail = $derived(filterSections({
    search: searchQuery,
    sortable: sortOptions.length > 0,
    grade: { options: availableGrades, selected: selectedGradeFilter },
    subject: { options: availableSubjects, selected: selectedSubjectFilter },
    topic: { options: availableTopics, selected: selectedTopicFilter },
    pills: { options: testartOptions, selected: selectedTestartFilter, labelKey: 'common.filters.testart' },
  }));

  onMount(async () => {
    // The proposal notice e-mails link here (`?view=proposals`).
    const requested = page.url.searchParams.get('view');
    if (requested === 'shared' || requested === 'proposals') view = requested;
    try {
      // Must run before the check below, or it can run against a session the layout hasn't restored yet, bouncing a reload to /unlock.
      await awaitSessionReady();
      if (!$isUnlocked) {
        goto("/unlock");
        return;
      }
      await refreshExams();
    } finally {
      isInitializing = false;
    }
  });

  /** Overlapping calls coalesce into one more run, so a slow earlier fetch can't overwrite newer data. */
  async function refreshExams() {
    if (isRefreshing) {
      refreshAgain = true;
      return;
    }
    isRefreshing = true;
    try {
      do {
        refreshAgain = false;
        await doRefreshExams();
      } while (refreshAgain);
    } finally {
      isRefreshing = false;
    }
  }

  async function doRefreshExams() {
    await awaitSessionReady();
    const key = get(sessionStore).sessionKey;
    const { exams: loaded, failed } = await loadExamOverview(key);
    exams = loaded;
    examsLoadFailed = failed;

    try {
      // The summaries carry the counts (issue #414); hybrid counts this browser's results instead.
      const counts = await loadResultCounts(key, Promise.resolve(failed ? null : loaded));
      examStatsMap = counts.stats;
      studentCounts = counts.students;
      statsLoadFailed = false;
    } catch (e) {
      console.warn('Could not load the exam counts for the list:', e);
      examStatsMap = new Map();
      studentCounts = new Map();
      statsLoadFailed = true;
    }
    // The full exam mirror (offline copy, analytics links) refreshes once the list is shown.
    scheduleExamMirror(key);
    await Promise.all([loadSyncStatus(loaded), proposals?.refreshSummary()]);

    for (const exam of exams) {
      if (exam.retentionUntil) {
        const check = checkRetention(exam.retentionUntil);
        if (check.isExpired) {
          expiredExam = { exam, check };
          break;
        }
      }
    }

    expandedExams.prune(exams.map((e) => e.id));
    exerciseMap.reset();
    logoMap.reset();
    for (const id of expandedExams.ids()) {
      exerciseMap.ensure(id);
      logoMap.ensure(id);
    }
  }

  /** Changing the tab by hand drops a focus set from a card's proposal tag. */
  function switchView(next: string, focus?: ExamRecord) {
    proposals?.focus(focus?.id, focus?.title);
    view = next === 'shared' || next === 'proposals' ? next : 'own';
  }

  async function togglePause() {
    pauseBusy = true;
    pauseError = await toggleSharingPause();
    pauseBusy = false;
  }

  /** Update notices of own forks; a failed check only hides them. */
  async function loadSyncStatus(loaded: ExamRecord[]) {
    if (!sharingEnabled || !loaded.some((e) => e.copiedFromExamId)) {
      syncMap = new Map();
      return;
    }
    try {
      syncMap = new Map((await examSyncStatus()).map((s) => [s.examId, s]));
    } catch (e) {
      console.warn('Could not check shared originals for updates:', e);
      syncMap = new Map();
    }
  }

  async function handleImportArchive(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    isImporting = true;
    importStatus = translate('dashboard.importDecrypting');
    try {
      // The conflict dialog is the one mounted in the root layout.
      if (await importArchiveInteractively(file)) await refreshExams();
    } finally {
      isImporting = false;
      importStatus = '';
    }
  }

  async function handleExtendRetention() {
    if (!expiredExam) return;
    const newDate = new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];
    expiredExam.exam.retentionUntil = newDate;
    const key = get(sessionStore).sessionKey;
    await saveExamEncrypted(expiredExam.exam, key);
    expiredExam = null;
    await refreshExams();
  }

  async function handleDeleteExpiredExam() {
    if (!expiredExam) return;
    const examId = expiredExam.exam.id;

    // Shared cascade so no owned table is missed. Expiry, not a teacher's delete: no trash entry.
    await examRepository.deleteLocalCascade(examId, { permanent: true });
    expiredExam = null;
    await refreshExams();
  }

  const examPreview = createPreviewFlow<ExamRecord>({
    kind: 'exam',
    idOf: (exam) => exam.id,
    titleOf: (exam) => exam.title || translate('dashboard.examList.untitledExam'),
    compile: async (exam, onStatus, onAngabe) => {
      const key = get(sessionStore).sessionKey;
      const ctx = await loadExamCompileContext(exam.id, key);
      if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
      return compileExamPreview({
        ...ctx,
        examItems: buildExamItems(ctx.exercises, ctx.mcGroups),
        key,
        onStatus,
        onAngabe,
      });
    },
    cached: async (exam) => {
      const key = get(sessionStore).sessionKey;
      const ctx = await loadExamCompileContext(exam.id, key);
      if (!ctx) return null;
      const cached = await getCurrentExamPreview({ ...ctx, examItems: buildExamItems(ctx.exercises, ctx.mcGroups), key });
      // The dashboard shows both sheets: a missing solution compiles both again.
      if (!cached || cached === 'stale') return cached;
      return cached.loesung ? { angabe: cached.angabe, loesung: cached.loesung } : 'stale';
    },
    reportFiles: async (exam, angabeUrl, loesungUrl) => {
      const key = get(sessionStore).sessionKey;
      const ctx = await loadExamCompileContext(exam.id, key);
      if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
      return examReportFiles({ ...ctx, examItems: buildExamItems(ctx.exercises, ctx.mcGroups), key }, angabeUrl, loesungUrl);
    },
  });

  /** Copies the exam without its results and opens the copy for editing (issue #121). */
  async function handleDuplicateExam(exam: ExamRecord) {
    duplicatingExamId = exam.id;
    duplicateError = '';
    try {
      const copy = await examRepository.duplicate(exam.id);
      await goto(`/exam/${copy.id}`);
    } catch (err: any) {
      duplicateError = translate('dashboard.duplicateFailed', { message: err?.message ?? '' });
    } finally {
      duplicatingExamId = null;
    }
  }

  /** Favorite/archive (issue #252): shown at once, saved per exam; a failure reloads the true state. */
  async function setExamFlags(targets: ExamRecord[], flags: { isFavorite?: boolean; archived?: boolean }) {
    flagError = '';
    const ids = new Set(targets.map((e) => e.id));
    const archivedAt = flags.archived ? new Date().toISOString() : undefined;
    exams = exams.map((e) => {
      if (!ids.has(e.id)) return e;
      const next = { ...e, ...(flags.isFavorite === undefined ? {} : { isFavorite: flags.isFavorite }) };
      if (flags.archived !== undefined) next.archivedAt = flags.archived ? (e.archivedAt ?? archivedAt) : undefined;
      return next;
    });
    try {
      for (const id of ids) await examRepository.saveFlags(id, flags); // NOSONAR: one PATCH per exam, like every exam write
    } catch {
      flagError = translate('common.listSections.flagFailed');
      await refreshExams();
    }
  }

  let selectedExams = $derived(filteredExams.filter((e) => selection.has(e.id)));
  let allSelectedFavorite = $derived(selectedExams.length > 0 && selectedExams.every((e) => e.isFavorite));
  let allSelectedArchived = $derived(selectedExams.length > 0 && selectedExams.every((e) => e.archivedAt));
  let allSelectedShared = $derived(selectedExams.length > 0 && selectedExams.every((e) => e.isShared));

  $effect.pre(() => {
    const key = sortKey;
    untrack(() => saveSort(SORT_STORAGE.exams, key));
  });

  // A filter change or a deleted exam drops it from the selection, so an action never hits an exam the teacher cannot see.
  $effect.pre(() => {
    const ids = filteredExams.map((e) => e.id);
    untrack(() => selection.prune(ids));
  });
</script>

<PageShell width="fluid">
  {#if isInitializing}
    <DashboardSessionState mode="loading" />
  {:else if !$isUnlocked}
    <DashboardSessionState mode="locked" />
  {:else}
    <PageHeader
      title={$t("dashboard.header.title")}
      subtitle={$t("dashboard.header.subtitle")}
      helpTopic="gettingStarted"
    >
      {#snippet actions()}
        {#if sharingEnabled}
          <SharingMenu
            kind="exam"
            shareAllDisabled={!exams.some((e) => !e.isShared)}
            unshareAllDisabled={!exams.some((e) => e.isShared)}
            onShareAll={() => shareFlow?.share(exams.filter((e) => !e.isShared), true)}
            onUnshareAll={() => shareFlow?.share(exams.filter((e) => e.isShared), false)}
            onTogglePause={togglePause}
          />
        {/if}
        <Button
          variant="outlined"
          severity="secondary"
          disabled={isImporting}
          icon={faUpload}
          onClick={() => fileInput?.click()}
        >
          {isImporting ? $t("dashboard.header.importing") : $t("dashboard.header.importButton")}
        </Button>
        <input
          bind:this={fileInput}
          type="file"
          id="importFile"
          accept={IMPORT_ACCEPT}
          onchange={handleImportArchive}
          disabled={isImporting}
          hidden
        />
        <Button href="/exam/new" icon={faPlus}>{$t("dashboard.header.createButton")}</Button>
      {/snippet}
    </PageHeader>

    {#if sharingEnabled}
      <SharingPauseBanner busy={pauseBusy} onResume={togglePause} />
      {#if pauseError}
        <Alert severity="danger" class="mb-3 xl:mb-6" onDismiss={() => (pauseError = '')}>{pauseError}</Alert>
      {/if}
      <Tabs
        class="mb-4"
        label={$t('examSharing.tabsLabel')}
        value={activeView}
        onChange={(id) => switchView(id)}
        items={[
          { id: 'own', label: $t('examSharing.tabOwn'), icon: faFileLines },
          { id: 'shared', label: $t('examSharing.tabShared'), icon: faShareNodes },
          { id: 'proposals', label: $t('exercises.contributions.tab'), icon: faCodePullRequest, count: pendingProposals || undefined },
        ]}
      />
      <ExamProposals bind:this={proposals} active={activeView === 'proposals'} bind:pending={pendingProposals} bind:byExam={proposalsByExam} onOpenExam={(id) => goto(`/exam/${id}`)} onChanged={refreshExams} />
    {/if}

    {#if importStatus}
      <Alert class="mb-6">{importStatus}</Alert>
    {/if}

    {#if expiredExam}
      <RetentionModal {expiredExam} onExtend={handleExtendRetention} onDelete={handleDeleteExpiredExam} />
    {/if}

    {#if duplicateError}
      <Alert severity="danger" class="mb-6">{duplicateError}</Alert>
    {/if}
    {#if flagError}
      <Alert severity="danger" class="mb-6">{flagError}</Alert>
    {/if}

    {#if examsLoadFailed}
      <Alert severity="danger" class="mb-6">{$t("dashboard.loadFailed")}</Alert>
    {/if}

    {#if statsLoadFailed && !examsLoadFailed}
      <Alert severity="danger" class="mb-6">{$t("dashboard.statsLoadFailed")}</Alert>
    {/if}

    {#if activeView === 'proposals'}
      <!-- Shown by ExamProposals above, which stays mounted for the counts. -->
    {:else if activeView === 'shared'}
      <SharedExamList />
    {:else if exams.length === 0}
      {#if !examsLoadFailed}
        <OnboardingEmptyState onAdded={refreshExams} />
      {/if}
    {:else}
      <FilterLayout
        title={$t('dashboard.header.filtersTitle')}
        toggleLabel={$t('dashboard.header.showFilters')}
        activeCount={activeFilterCount}
        sections={filterRail}
        busy={isRefreshing}
      >
        {#snippet filters()}
          <ListFilterPanel
            bind:searchQuery
            bind:selectedGrade={selectedGradeFilter}
            bind:selectedSubject={selectedSubjectFilter}
            bind:selectedTopic={selectedTopicFilter}
            searchPlaceholder={$t('dashboard.filterBar.searchPlaceholder')}
            gradeOptions={availableGrades}
            subjectOptions={availableSubjects}
            topicOptions={availableTopics}
            pillOptions={testartOptions}
            pillSelected={selectedTestartFilter}
            pillAllLabel={$t('dashboard.filterBar.allTestarts', { count: examsBeforeTestart.length })}
            {sortOptions}
            bind:sortKey
            onPillSelect={(value) => (selectedTestartFilter = value)}
          />
        {/snippet}

        <div class="flex min-w-0 flex-col gap-4">
        <SelectionToolbar
          count={selectedExams.length}
          total={filteredExams.length}
          countText={$t('dashboard.bulk.selection', { count: selectedExams.length })}
          selectAllLabel={$t('common.bulk.selectAll')}
          onSelectAll={(on) => (on ? selection.set(filteredExams.map((e) => e.id)) : selection.clear())}
        >
          {#snippet actions()}
            <Button size="sm" variant="outlined" icon={actionIcons.edit} disabled={!selectedExams.length} onClick={() => bulkActions?.open('edit', selectedExams)}>{$t('common.edit')}</Button>
            <Button size="sm" variant="outlined" icon={actionIcons.export} disabled={!selectedExams.length} onClick={() => bulkActions?.open('export', selectedExams)}>{$t('dashboard.bulk.exportAction')}</Button>
            <Button size="sm" variant="outlined" icon={actionIcons.favorite} disabled={!selectedExams.length} onClick={() => setExamFlags(selectedExams, { isFavorite: !allSelectedFavorite })}>
              {allSelectedFavorite ? $t('common.listSections.unfavoriteSelected') : $t('common.listSections.favoriteSelected')}
            </Button>
            <Button size="sm" variant="outlined" icon={allSelectedArchived ? actionIcons.unarchive : actionIcons.archive} disabled={!selectedExams.length} onClick={() => setExamFlags(selectedExams, { archived: !allSelectedArchived })}>
              {allSelectedArchived ? $t('common.listSections.unarchiveSelected') : $t('common.listSections.archiveSelected')}
            </Button>
            {#if sharingEnabled}
              <Button size="sm" variant="outlined" icon={actionIcons.share} disabled={!selectedExams.length || (!allSelectedShared && sharingPaused)} onClick={() => shareFlow?.share(selectedExams, !allSelectedShared)}>
                {allSelectedShared ? $t('examSharing.bulkUnshare') : $t('examSharing.bulkShare')}
              </Button>
            {/if}
            <Button size="sm" variant="outlined" severity="danger" icon={actionIcons.delete} disabled={!selectedExams.length} onClick={() => bulkActions?.open('delete', selectedExams)}>{$t('common.delete')}</Button>
          {/snippet}
        </SelectionToolbar>

        <ExamList
          exams={filteredExams}
          isSelected={(id) => selection.has(id)}
          onSelect={(id, on) => selection.toggle(id, on)}
          {examStatsMap}
          {studentCounts}
          statsKnown={!statsLoadFailed}
          exerciseMap={$exerciseMap}
          logoMap={$logoMap}
          isLoading={isRefreshing && exams.length === 0}
          expandedExams={$expandedExams}
          onToggleExam={expandedExams.toggle}
          onDelete={(exam) => bulkActions?.open('delete', [exam])}
          onPreview={examPreview.open}
          onExport={(exam) => bulkActions?.open('export', [exam])}
          onDuplicate={handleDuplicateExam}
          onExerciseSaved={() => expandedExams.ids().forEach((id) => exerciseMap.reload(id))}
          duplicatingId={duplicatingExamId}
          onFavorite={(exam, on) => setExamFlags([exam], { isFavorite: on })}
          onArchive={(exam, on) => setExamFlags([exam], { archived: on })}
          sharing={listSharing}
        />
        </div>
      </FilterLayout>
    {/if}
  {/if}
</PageShell>

<PreviewHost flow={examPreview} kind="exam" />

<ExamShareFlow bind:this={shareFlow} onChanged={async () => {
  selection.clear();
  await refreshExams();
}} />

<ExamBulkActions
  bind:this={bulkActions}
  submissionCount={(id) => examStatsMap.get(id)?.submissionCount ?? 0}
  onChanged={async () => {
    selection.clear();
    await refreshExams();
  }}
/>
