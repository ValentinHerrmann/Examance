<script lang="ts">
  // One MC item of the MC tab (`/exam/[id]/check/mc?submissionId=…&exerciseId=…&queue=…`, M5, issue #368). The step layout loads the stats once for dashboard and item; this view loads only the item's scan and scores.
  import { goto } from "$app/navigation";
  import { errorMessage } from "#lib/utils/errorText";
  import { onDestroy, untrack } from "svelte";
  import { get } from "svelte/store";
  import { sessionStore } from "#lib/stores/session";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { categorizeMcItem, mcQueue, type McQueueCategory, type McVerificationStats } from "#lib/grading/mcVerification";
  import { loadExamMcExercises } from "#lib/grading/mcExamLoad";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { scoreRepository } from "#lib/repositories/scoreRepository";
  import { openScan } from "#lib/db/dbEncryption";
  import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta, SubmissionRecord } from "#lib/db/schema";
  import McItemVerificationCard from "#lib/components/verify/McItemVerificationCard.svelte";
  import SubmissionVersionSelect from "#lib/components/verify/SubmissionVersionSelect.svelte";
  import { examNavContext } from "#lib/stores/shell";
  import { Alert, Modal, Button } from "#lib/components/ui";
  import { faArrowLeft } from "@fortawesome/free-solid-svg-icons";
  import { flushAll, flushQuestion, stageVerifiedQuestion } from "#lib/services/trainingDonation";
  import { gradeHref, mcCheckHref } from "#lib/utils/links";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { McItemPrefetch, neighbourRectsOf } from "#lib/grading/mcItemPrefetch";
  import { renderMcCrop } from "#lib/grading/mcCropRender";
  import { lowMemoryDevice } from "#lib/hardware/detect";

  interface Props {
    examId: string;
    submissionId: string;
    exerciseId: string;
    /** The queue Next/Prev walk; anything else (legacy URLs) walks every item. */
    queue: string;
    stats: McVerificationStats;
  }

  let { examId, submissionId, exerciseId, queue, stats }: Props = $props();

  let loading = $state(true);
  let errorMsg = $state("");
  // Raw: score records, scan bytes and exercises flow back into scoreRepository and the training donation.
  let currentExercise: ExerciseRecord | null = $state.raw(null);
  let currentScoreRecord: ExerciseScoreRecord | null = $state.raw(null);
  let currentNeighbourRects: Array<[number, number, number, number]> = $state.raw([]);
  let scanPdfBytes: Uint8Array | null = $state.raw(null);
  // The scan `scanPdfBytes` holds (submission id and scan IV): the next item of the same student reuses it instead of decrypting the scan again (#483).
  let scanPdfOf: string | null = null;
  let showEndOfQueueModal = $state(false);
  const guard = createLoadGuard();
  // The shown item's guard: a save that resolves after Next must not write into the next item.
  let shownIsStale: () => boolean = () => false;
  // Only the newest requested save updates the shown record, so queued saves never flip the card back.
  let saveSeq = 0;
  // Saves run one after another in request order, each bound to its item when requested.
  let saveChain: Promise<unknown> = Promise.resolve();
  // A row without a stored id gets one id for all its quick saves, never one per save.
  let newRowId: string | null = null;
  // Exercises are the exam's, not the item's: read once per view (cleared after an edit).
  let exercisesLoad: { examId: string; list: Promise<ExerciseRecord[]> } | null = null;
  // The next items are loaded and their crops drawn ahead (issue #444); a decrypted scan lives only while its crop renders.
  const prefetch = new McItemPrefetch({
    loadStudent: async (exam, id) => {
      const key = get(sessionStore).sessionKey;
      const [submission, scores] = await Promise.all([
        submissionRepository.getById(exam, id, key),
        scoreRepository.getBySubmissionId(exam, id, key),
      ]);
      return { submission, scores };
    },
    openScan: (submission) => decryptScan(submission),
    renderCrop: (options) => renderMcCrop(options),
  });
  const PREFETCH_AHEAD = lowMemoryDevice() ? 1 : 2;

  function examExercises(id: string): Promise<ExerciseRecord[]> {
    if (exercisesLoad?.examId !== id) {
      const list = loadExamMcExercises(id, get(sessionStore).sessionKey);
      exercisesLoad = { examId: id, list };
      list.catch(() => {
        if (exercisesLoad?.list === list) exercisesLoad = null;
      });
    }
    return exercisesLoad.list;
  }

  async function decryptScan(submission: SubmissionRecord): Promise<Uint8Array | null> {
    const key = get(sessionStore).sessionKey;
    if (!submission.scanCt || !submission.scanIv || !key) return null;
    return openScan(submission.id, submission.scanCt, submission.scanIv, key);
  }

  let activeQueueItems = $derived(
    queue === "failed" || queue === "unsure" || queue === "confident" ? mcQueue(stats.items, queue) : stats.items
  );
  let currentIndex = $derived(
    activeQueueItems.findIndex((i) => i.submissionId === submissionId && i.exerciseId === exerciseId)
  );
  let matchingItem = $derived(stats.items.find((i) => i.submissionId === submissionId && i.exerciseId === exerciseId));
  // Scoped to the queue, so the header badge matches the dashboard row this item was opened from.
  let inQueue = $derived(activeQueueItems.filter((i) => i.submissionId === submissionId));
  // Across queues: the "this student's other MC items" list.
  let studentItems = $derived(
    stats.items
      .filter((i) => i.submissionId === submissionId)
      .map((i) => ({
        exerciseId: i.exerciseId,
        exerciseLabel: i.exerciseLabel,
        category: categorizeMcItem(i),
        isReviewed: !!i.isReviewed,
      }))
  );

  async function loadItem(examId: string, submissionId: string, exerciseId: string) {
    const isStale = guard.begin();
    shownIsStale = isStale;
    newRowId = null;
    loading = true;
    errorMsg = "";
    try {
      const [exercises, { submission, scores }] = await Promise.all([
        examExercises(examId),
        prefetch.student(examId, submissionId),
      ]);
      const exercise = exercises.find((e) => e.id === exerciseId) ?? null;
      let bytes: Uint8Array | null = null;
      const scanOf = submission ? `${submission.id}:${submission.scanIv}` : null;
      if (scanOf && scanOf === scanPdfOf) bytes = scanPdfBytes;
      else if (submission) {
        try {
          bytes = await decryptScan(submission);
        } catch (err) {
          console.warn("Failed to decrypt scan PDF:", err);
        }
      }
      if (isStale()) return;
      if (!exercise) errorMsg = translate("scanning.verifyItem.exerciseNotFound");
      else if (!submission) errorMsg = translate("scanning.verifyItem.submissionNotFound");
      currentExercise = exercise;
      scanPdfBytes = bytes;
      scanPdfOf = bytes ? scanOf : null;
      currentScoreRecord = scores.find((s) => s.exerciseId === exerciseId) ?? null;
      currentNeighbourRects = neighbourRectsOf(scores, exerciseId);
      const index = activeQueueItems.findIndex((i) => i.submissionId === submissionId && i.exerciseId === exerciseId);
      if (index >= 0) prefetch.prefetch(examId, { submissionId, exerciseId }, activeQueueItems.slice(index + 1, index + 1 + PREFETCH_AHEAD), exercises);
    } catch (err: unknown) {
      if (isStale()) return;
      console.error("Failed to load MC verification item:", err);
      errorMsg = errorMessage(err) || translate("scanning.verifyItem.loadError");
    } finally {
      if (!isStale()) loading = false;
    }
  }

  /** An exercise edited in the dialog: everything read with the old version is dropped and the item reloads. */
  function handleExerciseSaved() {
    exercisesLoad = null;
    prefetch.clear();
    void loadItem(examId, submissionId, exerciseId);
  }

  $effect(() => {
    const ids = [examId, submissionId, exerciseId] as const;
    untrack(() => loadItem(...ids));
  });

  async function handleSave(exId: string, selectedOptions: number[], score: number, omrMeta: OmrScoreMeta) {
    // Read before the await: Next meanwhile loads another item into these fields.
    const isStale = shownIsStale;
    const seq = ++saveSeq;
    const bytes = scanPdfBytes;
    const record: ExerciseScoreRecord = {
      id: currentScoreRecord?.id ?? (newRowId ??= crypto.randomUUID()),
      submissionId,
      exerciseId: exId,
      score,
      selectedOptions,
      omrMeta,
    };
    // The cached rows get the answer at once, so going back before the save lands shows it, not the old one.
    prefetch.updateScore(examId, record);
    const run = saveChain.then(() => scoreRepository.saveOne(examId, record, get(sessionStore).sessionKey));
    saveChain = run.catch(() => undefined);
    try {
      await run;
    } catch (err) {
      // Not written: the next load of this student reads the server again.
      prefetch.forgetStudent(examId, record.submissionId);
      throw err;
    }
    // Opt-in training-data donation: only staged here, built once the teacher moves on.
    stageVerifiedQuestion(examId, record, bytes);
    if (!isStale()) {
      if (seq === saveSeq) currentScoreRecord = record;
    }
    // Moved on during the save: leaving already flushed this question, so its donation goes now.
    else void flushQuestion(record.submissionId, record.exerciseId);
  }

  /** Leaving a question donates it if it was verified (opt-in). */
  function leaveTo(href: string) {
    void flushQuestion(submissionId, exerciseId);
    goto(href);
  }

  onDestroy(() => {
    prefetch.clear();
    void flushAll();
  });
  // A locked session drops whatever was read ahead under its key.
  const stopSessionWatch = sessionStore.subscribe((s) => {
    if (!s.sessionKey) {
      prefetch.clear();
      scanPdfOf = null;
    }
  });
  onDestroy(stopSessionWatch);

  const itemHref = (item: { submissionId: string; exerciseId: string }, q: string = queue) =>
    mcCheckHref(examId, { submissionId: item.submissionId, exerciseId: item.exerciseId, queue: q });

  function handleNext() {
    const next = activeQueueItems[currentIndex + 1];
    leaveTo(currentIndex >= 0 && next ? itemHref(next) : mcCheckHref(examId));
  }

  function handlePrev() {
    if (currentIndex > 0) leaveTo(itemHref(activeQueueItems[currentIndex - 1]));
  }
</script>

<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
  <Button variant="text" severity="secondary" size="sm" icon={faArrowLeft} onClick={() => leaveTo(mcCheckHref(examId))}>
    {$t("scanning.verifyItem.backLink")}
  </Button>
  <!-- The other version's questions differ, so the dashboard reloads after a change. -->
  <SubmissionVersionSelect {examId} {submissionId} versionId={matchingItem?.versionId} exam={$examNavContext?.exam} onChanged={() => leaveTo(mcCheckHref(examId))} />
  {#if currentScoreRecord?.omrMeta?.run}
    {@const run = currentScoreRecord.omrMeta.run}
    <!-- The layout this answer was read with (issue #239). -->
    <span class="text-xs text-muted">
      {run.templatePinnedAt
        ? $t("scanning.verify.template.itemPinned", { date: $fmt.dateTime(run.templatePinnedAt) })
        : run.templateHash
          ? $t("scanning.verify.template.itemCurrent")
          : $t("scanning.verify.template.itemUnrecorded")}
    </span>
  {/if}
</div>

{#if loading && !currentExercise}
  <div class="p-12 text-center text-sm text-muted">{$t("scanning.verifyItem.loading")}</div>
{:else if errorMsg && !loading}
  <Alert severity="danger" class="mx-auto max-w-xl">{errorMsg}</Alert>
{:else if currentExercise}
  <McItemVerificationCard
    exercise={currentExercise}
    studentLabel={matchingItem?.studentLabel ||
      $t("scanning.verifyItem.submissionLabelFallback", { shortId: submissionId.slice(0, 8) })}
    {submissionId}
    studentTotal={inQueue.length}
    studentReviewed={inQueue.filter((i) => i.isReviewed).length}
    {studentItems}
    currentExerciseId={exerciseId}
    scoreRecord={currentScoreRecord}
    exerciseLabel={matchingItem?.exerciseLabel || ""}
    neighbourRects={currentNeighbourRects}
    {scanPdfBytes}
    currentIndex={Math.max(currentIndex, 0)}
    totalItems={activeQueueItems.length}
    onSave={handleSave}
    onNext={handleNext}
    onPrev={handlePrev}
    onEndOfQueue={() => (showEndOfQueueModal = true)}
    onOpenGrading={() => leaveTo(gradeHref(examId, { submissionId, exerciseId }))}
    busy={loading}
    cachedCrop={(key: string) => prefetch.takeCrop(key)}
    onExerciseSaved={handleExerciseSaved}
    onNavigateToItem={(targetExerciseId: string, category: McQueueCategory) =>
      leaveTo(itemHref({ submissionId, exerciseId: targetExerciseId }, category))}
  />
{/if}

<Modal
  open={showEndOfQueueModal}
  size="small"
  title={$t("scanning.itemCard.endOfQueueTitle")}
  onClose={() => (showEndOfQueueModal = false)}
>
  <p class="text-sm text-content">{$t("scanning.itemCard.endOfQueueMessage")}</p>
  {#snippet footer()}
    <Button onClick={() => leaveTo(mcCheckHref(examId))}>{$t("scanning.itemCard.backToDashboard")}</Button>
  {/snippet}
</Modal>
