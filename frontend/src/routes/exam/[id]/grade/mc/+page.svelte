<script lang="ts">
  import { faArrowsRotate, faLayerGroup, faPenToSquare, faRotateLeft } from "@fortawesome/free-solid-svg-icons";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { filledButton } from "#lib/exam/examProgress";
  import { examStepHref } from "#lib/exam/steps";
  import { mcStatus } from "#lib/exam/examChecks";
  import { goto } from "$app/navigation";
  import { errorMessage } from "#lib/utils/errorText";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { sessionStore } from "#lib/stores/session";
  import { askConfirm } from "#lib/stores/appDialogs";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, EmptyState, PageShell, Spinner, actionIcons } from "#lib/components/ui";
  import { mcQueue, summarizeMcCheck, type McDetectionItem } from "#lib/grading/mcVerification";
  import { useCheckStats } from "#lib/grading/checkStats.svelte";
  import McVerificationOverview from "#lib/components/verify/McVerificationOverview.svelte";
  import McVerificationQueue from "#lib/components/verify/McVerificationQueue.svelte";
  import McItemVerificationView from "#lib/components/verify/McItemVerificationView.svelte";
  import { contentHref, gradingStartHref, mcCheckHref } from "#lib/utils/links";
  import McDetectionSettingsPanel from "#lib/components/verify/McDetectionSettingsPanel.svelte";
  import McRerunDialog from "#lib/components/verify/McRerunDialog.svelte";
  import { createOmrRun } from "#lib/grading/omrSettings";
  import { omrSettingsStore } from "#lib/stores/omrSettings";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { loadExamMcExercises } from "#lib/grading/mcExamLoad";
  import { loadExamCompileContext } from "#lib/grading/omrTemplatePrep";
  import { omrPinState, versionCandidatesLoader, type OmrPinState } from "#lib/grading/omrTemplatePins";
  import { emptyRereadCounts, omrAnswerKeysOf, rereadEach, spawnOmrRunner } from "#lib/grading/mcRerun";
  import { restoreDetections } from "#lib/grading/mcBulkReview";
  import { examChecksState, examNavContext } from "#lib/stores/shell";
  import McSureCheck from "#lib/components/verify/McSureCheck.svelte";
  import ReviewProgress from "#lib/components/verify/ReviewProgress.svelte";

  let examId = $derived(page.params.id || "");
  // Set = one item (M5, formerly `/verify-item`); the step layout's stats serve both views (issue #368).
  let submissionId = $derived(page.url.searchParams.get("submissionId") || "");
  let exerciseId = $derived(page.url.searchParams.get("exerciseId") || "");
  let queue = $derived(page.url.searchParams.get("queue") || "all");

  const check = useCheckStats();
  let stats = $derived(check.stats);
  let loading = $derived(check.loading);
  let errorMsg = $derived(check.errorMsg);
  let pinState = $state.raw<OmrPinState | null>(null);

  let isRerunningMc = $state(false);
  let showRerunDialog = $state(false);
  let rerunMcMessage = $state("");
  let rerunMcError = $state("");
  let isResettingReviews = $state(false);
  let resetReviewsMessage = $state("");
  let resetReviewsError = $state("");
  const refresh = () => check.refresh();

  /** The newest pin against the current layout (issue #239); a failed read leaves the note out. */
  async function loadPinState(id: string) {
    try {
      const key = get(sessionStore).sessionKey;
      const ctx = await loadExamCompileContext(id, key);
      const state = ctx ? await omrPinState(ctx, key) : null;
      if (id === examId) pinState = state;
    } catch (err) {
      console.warn("Failed to read the pinned OMR templates:", err);
    }
  }

  function requestRerunMcDetection() {
    if (!examId || isRerunningMc || isResettingReviews) return;
    showRerunDialog = true;
  }

  /** Re-detects every MC question. Verified ones keep answer, score and review; only their detection is refreshed (issue #32). Hand-typed scores without a detection are never touched. */
  async function handleRerunMcDetection() {
    showRerunDialog = false;
    if (!examId || isRerunningMc || isResettingReviews) return;
    isRerunningMc = true;
    rerunMcMessage = translate("scanning.verify.loadingTemplate");
    rerunMcError = "";

    try {
      const key = get(sessionStore).sessionKey;
      // A locked session cannot open the scans: never report "complete" for nothing read.
      if (!key) {
        rerunMcMessage = "";
        rerunMcError = translate("scanning.verify.rerunLocked");
        return;
      }
      // Pins first (issue #239), then the current layout; each submission is re-read with its own version's templates, the one it fit before first.
      const candidatesOf = versionCandidatesLoader(examId, key);
      const loaded = await candidatesOf(undefined, (msg) => {
        rerunMcMessage = `${translate("scanning.verify.autoPreparingTemplate")} - ${msg}`;
      });
      if (loaded.candidates.length === 0) {
        rerunMcMessage = "";
        rerunMcError = translate("scanning.verify.autoPrepareFailed", { message: loaded.currentError ?? loaded.pinsError ?? translate("scanning.examContextNotFound") });
        return;
      }

      const [mcExercises, submissions] = await Promise.all([
        loadExamMcExercises(examId, key),
        // No scans in the list: `rereadEach` fetches each one right before its re-read (issue #414).
        submissionRepository.getByExamId(examId, key),
      ]);

      if (submissions.length === 0) {
        rerunMcMessage = "";
        rerunMcError = translate("scanning.verify.noSubmissions");
        return;
      }

      const answerKeys = omrAnswerKeysOf(mcExercises);
      const runner = spawnOmrRunner();
      // One settings snapshot for the whole re-run, stamped into every row it writes.
      const omrRun = createOmrRun("rerun", get(omrSettingsStore));
      const counts = emptyRereadCounts();
      let processed = 0;
      const progress = (current: number, total: number) => {
        processed = current;
        rerunMcMessage = translate("scanning.verify.processingSubmission", { current, total });
      };

      try {
        await rereadEach(submissions, { examId, key, templatesOf: async (versionId) => (await candidatesOf(versionId)).candidates, answerKeys, omrRun, runOmr: runner.run }, counts, progress);
      } finally {
        runner.terminate();
      }
      const { updated, redetectedVerified, alignmentFailures, pagesSkippedNoTemplate, unreadable } = counts;

      rerunMcMessage =
        translate("scanning.verify.rerunComplete", { updated, processed }) +
        (redetectedVerified > 0
          ? translate("scanning.verify.rerunKeptReviewed", { count: redetectedVerified })
          : "") +
        (alignmentFailures > 0
          ? translate("scanning.verify.rerunAlignmentFailures", { count: alignmentFailures })
          : "") +
        (pagesSkippedNoTemplate > 0
          ? translate("scanning.verify.rerunPagesSkippedNoTemplate", { count: pagesSkippedNoTemplate })
          : "") +
        (unreadable > 0 ? translate("scanning.verify.rerunUnreadable", { count: unreadable }) : "");
      await refresh();
    } catch (err: unknown) {
      rerunMcError = errorMessage(err) || translate("scanning.verify.rerunError");
      rerunMcMessage = "";
    } finally {
      isRerunningMc = false;
    }
  }

  async function handleResetAllReviews() {
    if (!examId || isRerunningMc || isResettingReviews) return;
    if (!(await askConfirm(translate("scanning.verify.confirmResetAllReviews"), { severity: "danger" }))) return;

    isResettingReviews = true;
    resetReviewsMessage = "";
    resetReviewsError = "";

    try {
      const resetCount = await restoreDetections(examId, get(sessionStore).sessionKey);

      resetReviewsMessage = translate("scanning.verify.resetReviewsComplete", { count: resetCount });
      await refresh();
    } catch (err: unknown) {
      resetReviewsError = errorMessage(err) || translate("scanning.verify.resetReviewsError");
    } finally {
      isResettingReviews = false;
    }
  }

  /** Against selection bias in the (future) training data: teachers mostly review flagged items, so confident readings rarely get checked. Opens a random unverified confident one. */
  function openRandomConfidentItem() {
    const candidates = otherItems.filter((i) => !i.isReviewed);
    if (candidates.length === 0) return;
    openVerifyItem(candidates[Math.floor(Math.random() * candidates.length)], "confident");
  }

  function openVerifyItem(item: McDetectionItem, queueTag: string = "all") {
    goto(mcCheckHref(examId, { submissionId: item.submissionId, exerciseId: item.exerciseId, queue: queueTag }));
  }

  // Each queue's badge counts only that queue's items, so a student gets an independent "reviewed/total" per category instead of one combined count repeated in every section.
  function buildStudentProgress(items: McDetectionItem[]) {
    const map = new Map<string, { total: number; reviewed: number }>();
    for (const it of items) {
      const entry = map.get(it.submissionId) ?? { total: 0, reviewed: 0 };
      entry.total += 1;
      if (it.isReviewed) entry.reviewed += 1;
      map.set(it.submissionId, entry);
    }
    return map;
  }

  let failedItems = $derived(stats ? mcQueue(stats.items, "failed") : []);
  let unsureItems = $derived(stats ? mcQueue(stats.items, "unsure") : []);
  let otherItems = $derived(stats ? mcQueue(stats.items, "confident") : []);
  let failedProgress = $derived(buildStudentProgress(failedItems));
  let unsureProgress = $derived(buildStudentProgress(unsureItems));
  let confidentProgress = $derived(buildStudentProgress(otherItems));

  let summary = $derived(stats ? summarizeMcCheck(stats.items, stats.agentItems) : null);
  let nav = $derived($examNavContext?.examId === examId ? $examNavContext : null);
  let noScans = $derived(nav?.progress.scan?.count === 0);
  let checks = $derived($examChecksState?.examId === examId ? $examChecksState.checks : null);
  // The first reading still to look at: failed, then unsure, then the sure ones the chosen mode asks for.
  let firstOpen = $derived.by(() => {
    const sureOpen = !!summary && !mcStatus({ ...summary, open: 0 }, checks).done;
    return [...failedItems, ...unsureItems, ...(sureOpen ? otherItems : [])].find((item) => !item.isReviewed) ?? null;
  });
  let filled = $derived(
    filledButton("grade", {
      loaded: !!errorMsg || (!!stats && !!nav?.loaded),
      status: stats ? { done: stats.totalQuestions === 0 ? !noScans : !firstOpen } : undefined,
      digitalGrading: nav?.exam?.digitalGrading,
      noScans,
    }),
  );
  // The pin note follows each fresh load of the stats (issue #239).
  $effect.pre(() => {
    const id = examId;
    if (check.stats) untrack(() => void loadPinState(id));
  });
</script>

<PageShell width="fluid">
  {#if submissionId && exerciseId}
    {#if stats}
      <McItemVerificationView {examId} {submissionId} {exerciseId} {queue} {stats} />
    {:else if errorMsg}
      <Alert severity="danger" class="mx-auto max-w-xl">{errorMsg}</Alert>
    {:else}
      <div class="p-12 text-center text-sm text-muted">{$t("scanning.verifyItem.loading")}</div>
    {/if}
  {:else}
    <ExamPageHeader
      {examId}
      step="grade"
      title={$t("scanning.verify.heading")}
      hint={$t("scanning.verify.description")}
      taskOpen={filled !== "next"}
      helpTopic="scanning"
    >
      {#snippet actions()}
        <Button
          variant="outlined" severity="secondary"
          size="sm"
          icon={faRotateLeft}
          onClick={handleResetAllReviews}
          disabled={isRerunningMc || isResettingReviews || loading}
        >
          {isResettingReviews ? $t("scanning.verify.resettingReviews") : $t("scanning.verify.resetReviews")}
        </Button>
        <Button
          variant="outlined" severity="secondary"
          size="sm"
          icon={actionIcons.compile}
          onClick={requestRerunMcDetection}
          disabled={isRerunningMc || isResettingReviews || loading || !stats}
          loading={isRerunningMc}
        >
          {isRerunningMc ? $t("scanning.verify.rerunning") : $t("scanning.verify.rerun")}
        </Button>
        <Button
          variant="outlined" severity="secondary"
          size="sm"
          icon={faArrowsRotate}
          onClick={refresh}
          disabled={loading || isRerunningMc || isResettingReviews}
        >
          {loading ? $t("scanning.verify.refreshing") : $t("scanning.verify.refresh")}
        </Button>
      {/snippet}
    </ExamPageHeader>

    {#if rerunMcMessage}
      <Alert severity="info" class="mb-6">{rerunMcMessage}</Alert>
    {/if}
    {#if rerunMcError}
      <Alert severity="danger" class="mb-6">{rerunMcError}</Alert>
    {/if}
    {#if resetReviewsMessage}
      <Alert severity="info" class="mb-6">{resetReviewsMessage}</Alert>
    {/if}
    {#if resetReviewsError}
      <Alert severity="danger" class="mb-6">{resetReviewsError}</Alert>
    {/if}

    {#if loading && !stats}
      <div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("scanning.verify.loading")}</div>
    {:else if errorMsg}
      <Alert severity="danger" class="mb-6">{errorMsg}</Alert>
    {:else if stats}
      {#if stats.totalQuestions === 0}
        <EmptyState title={$t("scanning.verify.emptyTitle")} description={$t("scanning.verify.emptyDescription")}>
          {#snippet actions()}
            {#if stats.agentItems.length > 0}
              <Button variant="outlined" severity="secondary" icon={faPenToSquare} href={gradingStartHref(examId)}>{$t("grading.tabs.exercises")}</Button>
            {/if}
            <Button variant="outlined" severity="secondary" icon={faLayerGroup} href={contentHref(examId)}>{$t("scanning.verify.examSetup")}</Button>
            <Button variant={filled === "toScans" ? "solid" : "outlined"} icon={actionIcons.next} href={examStepHref(examId, "scan")}>{$t("grading.start.toScans")}</Button>
          {/snippet}
        </EmptyState>
      {:else}
        <ReviewProgress
          class="mb-6"
          heading={$t("scanning.overview.progressHeading")}
          overall={$t("scanning.overview.progressOverall", { reviewed: stats.qualityStats.totalReviewed, total: stats.totalQuestions })}
          rows={[
            { key: "failed", tone: "failed", label: $t("scanning.overview.progressFailedLabel"), ...stats.qualityStats.failedConfidence },
            { key: "unsure", tone: "unsure", label: $t("scanning.overview.progressUnsureLabel"), ...stats.qualityStats.ambiguousConfidence },
            { key: "sure", tone: "sure", label: $t("scanning.overview.progressHighLabel"), ...stats.qualityStats.highConfidence },
          ]}
        />

        <div class="grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(22rem,1fr)]">
          <div class="flex min-w-0 flex-col gap-4 xl:order-2">
            {#if summary}
              <McSureCheck
                {examId}
                {summary}
                sureOpen={otherItems.filter((i) => !i.isReviewed)}
                onOpenSample={openRandomConfidentItem}
                onChanged={refresh}
              />
            {/if}
            <McDetectionSettingsPanel runs={stats.detectionRuns} current={$omrSettingsStore} comparison={stats.algorithmComparison} templates={stats.templatesUsed} pin={pinState} />
          </div>

          <div class="min-w-0 xl:order-1">
            <McVerificationQueue
              {examId}
              title={$t("scanning.verify.queueFailed")}
              items={failedItems}
              studentProgress={failedProgress}
              emptyMessage={$t("scanning.verify.emptyFailed")}
              queueTag="failed"
              exam={$examNavContext?.exam}
              filledItem={filled === "gradeNext" ? firstOpen : null}
            />
            <McVerificationQueue
              {examId}
              title={$t("scanning.verify.queueUnsure")}
              items={unsureItems}
              studentProgress={unsureProgress}
              emptyMessage={$t("scanning.verify.emptyUnsure")}
              queueTag="unsure"
              exam={$examNavContext?.exam}
              filledItem={filled === "gradeNext" ? firstOpen : null}
            />
            <McVerificationQueue
              {examId}
              title={$t("scanning.verify.queueOther")}
              items={otherItems}
              studentProgress={confidentProgress}
              emptyMessage={$t("scanning.verify.emptyOther")}
              queueTag="confident"
              exam={$examNavContext?.exam}
              filledItem={filled === "gradeNext" ? firstOpen : null}
            />
          </div>
        </div>

        <McVerificationOverview {stats} />
      {/if}
    {/if}
  {/if}

  {#if stats}
    <McRerunDialog
      open={showRerunDialog}
      runs={stats.detectionRuns}
      current={$omrSettingsStore}
      unreviewedCount={stats.items.filter((i) => !i.isReviewed).length}
      reviewedCount={stats.items.filter((i) => i.isReviewed).length}
      undetectedScoreCount={stats.undetectedScoreCount}
      onConfirm={handleRerunMcDetection}
      onCancel={() => (showRerunDialog = false)}
    />
  {/if}
</PageShell>
