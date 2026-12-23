<script lang="ts">
  import { errorMessage, errorText } from "#lib/utils/errorText";
  import { moduleOn } from "#lib/modules/modules";
  // The exam's Overview (issue #212): its details, the key figures the step badges don't show, the linked workflow, the exam-wide actions and "Continue" into the next unfinished step. Navigation lives in the sidebar only.
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { get } from "svelte/store";
  import type { ExamRecord, ExerciseRecord, SubmissionRecord } from "#lib/db/schema";
  import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
  import { exercisesOfVersion } from "#lib/exam/versions";
  import { loadExamSubmissions } from "#lib/exam/loadExam";
  import { continueStep } from "#lib/exam/examProgress";
  import { EXAM_STEPS, examStepHref } from "#lib/exam/steps";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { deleteScans } from "#lib/scan/scanActions";
  import { examRepository } from "#lib/repositories/examRepository";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import { sessionStore, awaitSessionReady } from "#lib/stores/session";
  import { examNavContext } from "#lib/stores/shell";
  import { examCourse } from "#lib/utils/examLabel";
  import { computeExamStats } from "#lib/utils/examStats";
  import { fmt } from "#lib/utils/format";
  import ExamDetailsForm from "#lib/components/exam/ExamDetailsForm.svelte";
  import ExamExportModal from "#lib/components/exam/ExamExportModal.svelte";
  import ExamTimerDialog from "#lib/components/exam/ExamTimerDialog.svelte";
  import { faStopwatch } from "@fortawesome/free-solid-svg-icons";
  import ExamShareFlow from "#lib/components/exam/ExamShareFlow.svelte";
  import SharingButtons from "#lib/components/sharing/SharingButtons.svelte";
  import { examSyncStatus, type ExamSyncStatus } from "#lib/api/examSharing";
  import { capabilitiesStore, featuresStore } from "#lib/stores/capabilities";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import ExamStepLinks from "#lib/components/exam/ExamStepLinks.svelte";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { t, translate, type TranslationKey } from "#lib/i18n";
  import { Alert, Button, Card, ConfirmDialog, Menu, MenuItem, PageShell, SaveStatus, actionIcons } from "#lib/components/ui";
  import KeepStatisticsOption from "#lib/components/stats/KeepStatisticsOption.svelte";
  import { deleteKeepingStatistics } from "#lib/analytics/deleteKeepingStatistics";
  import { IDLE_SAVE, type AutosaveStatus } from "#lib/utils/autosave";
  import { sumMaxPoints } from "#lib/grading/examTotals";

  let examId = $derived(page.params.id || "");

  let exam = $state.raw<ExamRecord | null>(null);
  let exercises: ExerciseRecord[] = $state.raw([]);
  let submissions: SubmissionRecord[] = $state.raw([]);
  // Set when the submission read failed: counts show "–" and "delete all" is off, never "no submissions".
  let submissionsLoadError = $state("");
  let loadError = $state("");
  let notice = $state("");
  let actionError = $state("");

  let detailsStatus = $state<AutosaveStatus>(IDLE_SAVE);
  let exportOpen = $state(false);
  let timer: ReturnType<typeof ExamTimerDialog> | undefined = $state();
  let confirming: "exam" | "submissions" | null = $state(null);
  let busy = $state(false);
  let keepStatistics = $state(true);
  let statisticsRecords = $state.raw<Record<string, string>>({});
  let isDuplicating = $state(false);
  let shareFlow: ExamShareFlow | undefined = $state();
  // Sharing (issue #251): stopping is never gated; sharing waits while the teacher paused it.
  let sharingEnabled = $derived($featuresStore.exercise_sharing === true);
  let canShare = $derived(sharingEnabled && $capabilitiesStore?.sharingPaused !== true);
  /** This fork's state against its original; undefined for an original or while unknown. */
  let sync = $state.raw<ExamSyncStatus | undefined>(undefined);

  const loadGuard = createLoadGuard();
  async function load(id: string) {
    await awaitSessionReady();
    const isStale = loadGuard.begin();
    const key = get(sessionStore).sessionKey;
    loadError = "";
    // Independent reads run together (issue #414); the submission read reports its own failure.
    const subsRead = loadExamSubmissions(id, key, isStale);
    try {
      const [found, exs] = await Promise.all([loadExamEncrypted(id, key), loadExamExercisesEncrypted(id, key)]);
      const record = found || null;
      if (isStale()) return;
      exam = record;
      // The first version's exercises: points and counts of one printed exam (issues #339, #348).
      exercises = record ? exercisesOfVersion(exs, record) : exs;
      if (!record) loadError = translate("exam.page.examNotFoundOrDeleted");
      void loadSync(record, isStale);
    } catch (err) {
      if (!isStale()) loadError = errorText(err);
    }
    const loaded = await subsRead;
    if (!loaded) return;
    submissions = loaded.submissions;
    submissionsLoadError = loaded.error;
  }

  /** A failed check only leaves the Update button outlined. */
  async function loadSync(record: ExamRecord | null, isStale: () => boolean) {
    sync = undefined;
    if (!record?.copiedFromExamId || !sharingEnabled) return;
    try {
      const found = (await examSyncStatus()).find((s) => s.examId === record.id);
      if (!isStale()) sync = found;
    } catch (err) {
      console.warn("Could not check the shared original for updates:", err);
    }
  }

  let totalPoints = $derived(sumMaxPoints(exercises));
  let stats = $derived(computeExamStats(submissions).get(examId));
  let progress = $derived($examNavContext?.examId === examId ? $examNavContext.progress : {});
  let next = $derived(continueStep(progress, exam?.digitalGrading, $moduleOn));
  let nextLabel = $derived(EXAM_STEPS.find((s) => s.step === next)?.labelKey);
  let course = $derived(exam ? examCourse(exam) : "");
  let subtitle = $derived(exam ? [exam.testart, [course, exam.fach].filter(Boolean).join(", "), exam.datum].filter(Boolean).join(" · ") : "");

  const GRADING_KEY_LABELS: Record<string, TranslationKey> = {
    linear_50: "exam.metadata.gradeType.linear50",
    linear_40: "exam.metadata.gradeType.linear40",
    even_split: "exam.metadata.gradeType.even",
  };
  let gradingKeyLabel = $derived(
    exam?.gradingKey ? $t(GRADING_KEY_LABELS[exam.gradingKey.preset] ?? "exam.metadata.gradeType.custom") : null,
  );


  const missing = (value: number | null | undefined) => (value === null || value === undefined ? $t("exam.overview.noValue") : String(value));

  let figures = $derived([
    ["common.points", String(totalPoints)],
    ["exam.overview.average", stats?.avgScore != null ? $fmt.number(stats.avgScore) : missing(null)],
    ["exam.overview.gradingKey", gradingKeyLabel ?? missing(null)],
  ] as [TranslationKey, string][]);

  async function deleteExam() {
    if (!exam) return;
    busy = true;
    actionError = "";
    try {
      // One cascade, shared with the dashboard and the repository, so no owned table is missed; the keep choice (#238) follows a successful delete.
      const outcome = await deleteKeepingStatistics([exam.id], statisticsRecords, keepStatistics, (id) => examRepository.delete(id));
      if (outcome.deleteFailed.length) throw outcome.deleteFailed[0].error;
      if (outcome.keepFailed.length) actionError = translate("stats.keepOption.saveFailed", { items: exam.title ?? "" });
      else window.location.href = "/exams";
    } catch (err: unknown) {
      actionError = translate("exam.page.delete.failed", { message: errorMessage(err) });
    } finally {
      busy = false;
    }
  }

  async function deleteAllSubmissions() {
    if (!exam || submissionsLoadError) return;
    const examId = exam.id;
    const key = get(sessionStore).sessionKey;
    busy = true;
    actionError = "";
    try {
      // One trash entry for the whole action (issue #125); students from the class list stay.
      await deleteScans(examId, submissions, { group: newTrashGroup(), key });
      confirming = null;
      notice = translate("exam.page.submissions.allDeleted");
    } catch (err: unknown) {
      actionError = translate("exam.page.submissions.deleteFailed", { message: errorMessage(err) });
    } finally {
      busy = false;
    }
    // Also after a failure: the scans deleted before it are gone.
    if (exam?.id === examId) submissions = await submissionRepository.getByExamId(examId, key).catch(() => submissions);
  }

  /** A copy with the same exercises and settings but no results (issue #121), opened right away. */
  async function duplicateExam() {
    if (!exam) return;
    isDuplicating = true;
    notice = "";
    try {
      const copy = await examRepository.duplicate(exam.id);
      await goto(`/exam/${copy.id}`);
    } catch (err: unknown) {
      loadError = translate("dashboard.duplicateFailed", { message: errorMessage(err) ?? "" });
    } finally {
      isDuplicating = false;
    }
  }

  $effect.pre(() => {
    const id = examId;
    if (browser && id) untrack(() => void load(id));
  });
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="overview" title={$t("exam.sidebar.overview")} hint={subtitle || undefined} next={false}>
    {#snippet actions()}
      {#if exam}
        <span class="inline-flex items-center gap-1">
          <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.export} onClick={() => (exportOpen = true)}>
            {$t("exam.overview.backup")}
          </Button>
          <InfoTip text={$t("exam.overview.backupHint")} />
        </span>
        {#if $moduleOn("exam_timer")}
          <Button size="sm" variant="outlined" severity="secondary" icon={faStopwatch} onClick={() => exam && timer?.open(exam)}>{$t("export.timer.action")}</Button>
        {/if}
        {#if sharingEnabled}
          {@const current = exam}
          <SharingButtons
            shared={!!current.isShared}
            {sharingEnabled}
            {canShare}
            isFork={!!current.copiedFromExamId}
            sync={sync?.state}
            proposable={sync?.proposable}
            onShare={() => shareFlow?.share([current], !current.isShared)}
            onUpdate={() => shareFlow?.update(current)}
            onPropose={() => shareFlow?.propose(current)}
            onUnlink={() => shareFlow?.unlink(current)}
          />
        {/if}
        <Menu label={$t("exam.overview.more")} icon={actionIcons.more} align="end">
          {#snippet children({ close })}
            <MenuItem icon={actionIcons.duplicate} disabled={isDuplicating} onSelect={() => { close(); void duplicateExam(); }}>
              {$t("common.duplicate")}
            </MenuItem>
            <MenuItem
              icon={actionIcons.delete}
              danger
              disabled={!!submissionsLoadError || submissions.length === 0}
              onSelect={() => { close(); confirming = "submissions"; }}
            >
              {$t("exam.actionBar.deleteSubmissions")}
            </MenuItem>
            <MenuItem icon={actionIcons.delete} danger onSelect={() => { close(); confirming = "exam"; }}>
              {$t("exam.actionBar.delete")}
            </MenuItem>
          {/snippet}
        </Menu>
        {#if nextLabel}
          <Button href={examStepHref(examId, next)} iconRight={actionIcons.next}>{$t("exam.flow.continue", { step: $t(nextLabel) })}</Button>
        {/if}
      {/if}
    {/snippet}
  </ExamPageHeader>

  {#if loadError}<Alert severity="danger" class="mb-3 xl:mb-6">{loadError}</Alert>{/if}
  {#if submissionsLoadError}<Alert severity="danger" class="mb-3 xl:mb-6">{submissionsLoadError}</Alert>{/if}
  {#if notice}<Alert severity="success" class="mb-3 xl:mb-6">{notice}</Alert>{/if}
  {#if exercises.some((ex) => ex.codeWithheld)}
    <!-- Imported from another teacher's results-only archive: grading and statistics work, compiling doesn't. -->
    <Alert severity="info" title={$t("exam.resultsOnly.badge")} class="mb-3 xl:mb-6">{$t("exam.resultsOnly.noCompile")}</Alert>
    {#if exam?.isShared}<Alert severity="warning" class="mb-3 xl:mb-6">{$t("examSharing.notice.hiddenWithheld", { names: exercises.filter((ex) => ex.codeWithheld).map((ex) => ex.name || "?").join(", ") })}</Alert>{/if}
  {/if}

  {#if !exam && !loadError}
    <div class="text-muted">{$t("exam.page.loading")}</div>
  {:else if exam}
    <!-- The details are edited in place: the page has the room, a dialog would only hide them (issue #212). -->
    <div class="grid min-w-0 grid-cols-1 items-start gap-4 xl:gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card title={$t("exam.overview.details")}>
        {#snippet actions()}<SaveStatus status={detailsStatus} />{/snippet}
        <ExamDetailsForm
          {exam}
          {exercises}
          bind:status={detailsStatus}
          onSaved={(updated) => (exam = updated)}
        />
      </Card>

      <Card title={$t("exam.overview.keyFigures")}>
        <!-- Only what the workflow badges below don't already show. -->
        <dl class="m-0 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1">
          {#each figures as [labelKey, value] (labelKey)}
            <div class="min-w-0 rounded-md bg-surface-inset px-3 py-2">
              <dt class="truncate text-xs text-muted">{$t(labelKey)}</dt>
              <dd class="m-0 truncate text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          {/each}
        </dl>
      </Card>

      <Card class="lg:col-span-2" title={$t("exam.overview.workflow")}>
        <ExamStepLinks {examId} {progress} layout="stepper" digitalGrading={exam?.digitalGrading} />
      </Card>
    </div>

  {/if}
</PageShell>

<ExamTimerDialog bind:this={timer} />

<ExamShareFlow bind:this={shareFlow} onChanged={() => load(examId)} />

{#if exportOpen}
  <ExamExportModal exams={[{ ...exam, id: examId, title: exam?.title ?? "" }]} onClose={() => (exportOpen = false)} />
{/if}


<ConfirmDialog
  open={confirming === "exam"}
  title={$t("exam.overview.deleteTitle")}
  message={translate("exam.page.delete.confirmMessage", { title: exam?.title ?? "" }) + " " + translate("common.trashHint", { days: TRASH_DAYS })}
  confirmText={$t("exam.actionBar.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  error={confirming === "exam" ? actionError : ""}
  onConfirm={deleteExam}
  onCancel={() => (confirming = null)}
>
  <KeepStatisticsOption examIds={confirming === "exam" && exam?.id ? [exam.id] : []} bind:keep={keepStatistics} bind:records={statisticsRecords} />
</ConfirmDialog>

<ConfirmDialog
  open={confirming === "submissions"}
  title={$t("exam.overview.deleteSubmissionsTitle")}
  message={translate("exam.page.submissions.confirmDeleteAll", { count: submissions.length }) + " " + translate("common.trashHint", { days: TRASH_DAYS })}
  confirmText={$t("exam.actionBar.deleteSubmissions")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  error={confirming === "submissions" ? actionError : ""}
  onConfirm={deleteAllSubmissions}
  onCancel={() => (confirming = null)}
/>
