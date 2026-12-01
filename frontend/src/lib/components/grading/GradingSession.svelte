<script lang="ts" module>
  import type { TargetFilter as Filter } from "#lib/grading/gradingTargets";

  /** Narrows the session (the AI review): only these students, and the stepper stops only at the exercises `keep` returns for each; absent = every student, MC skipped. */
  export interface GradingScope {
    submissionIds: ReadonlySet<string>;
    keep: (submissionId: string) => Filter;
    /** Records the exercises confirmed while a student was shown, before Next leaves them. */
    settle: (submissionId: string, confirmedExerciseIds: string[]) => void;
    /** The next student index with open items after `fromIndex`, wrapping around; null when none are left. */
    nextOpen: (order: string[], fromIndex: number) => number | null;
    /** Called instead of the end-of-submissions dialog once nothing is left open. */
    onDone: () => void;
  }
</script>

<script lang="ts">
  // One grading flow (issue #368): the grade route and the AI review of "Check automatic results" both run it; `scope` narrows it to some students and exercises.
  import type { Snippet } from "svelte";
  import { beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, onDestroy } from "svelte";
  import type {
    SubmissionRecord,
    ExerciseRecord,
    ExerciseScoreRecord,
    ExamRecord,
  } from "#lib/db/schema";
  import { scoreRepository } from "#lib/repositories/scoreRepository";
  import {
    loadExamEncrypted,
    loadExamExercisesEncrypted,
    openAnnotation,
    sealAnnotation,
  } from "#lib/db/dbEncryption";
  import { calculateGradeDetail } from "#lib/analytics/gradingKey";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { sessionStore, isUnlocked, awaitSessionReady } from "#lib/stores/session";
  import { get } from "svelte/store";
  import { gradingStore, type VectorStroke } from "#lib/grading/gradingStore";
  import { isAgentSuggestion, isUnconfirmedAgentScore } from "#lib/grading/agentSuggestions";
  import { gradingTargets, selectTarget, skipMc, stepTargets, type TargetFilter } from "#lib/grading/gradingTargets";
  import { saveSubmissionScores } from "#lib/grading/scoreService";
  import { buildGradingSheet, carriedMcState } from "#lib/grading/gradingSheet";
  import { mergeServerLayer } from "#lib/grading/annotationMerge";
  import { AnnotationsChangedError } from "#lib/repositories/submissionRepository";
  import GradingWorkspace from "#lib/components/grading/GradingWorkspace.svelte";
  import { loadScoreBoxContext, type ScoreBoxContext } from "#lib/grading/scoreBoxes";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, EmptyState } from "#lib/components/ui";
  import { palmGuard } from "#lib/components/grading/palmGuard";
  import { penSeenStore } from "#lib/stores/penInput";
  import { createAutosave } from "#lib/utils/autosave";
  import { initReviews, resetReviews, showReview } from "#lib/sharing/reviewService";
  import { exercisesForSubmission, uniqueExercises, versionIdOf } from "#lib/exam/versions";

  interface Props {
    examId: string;
    scope?: GradingScope;
    /** Shown above the workspace (the AI review's bar), with the shown student's exercises and position. */
    banner?: Snippet<[{ exercises: ExerciseRecord[]; position: number; total: number }]>;
  }

  let { examId, scope, banner }: Props = $props();

  // Raw: these records go straight back to repositories (currentSub is saved as-is).
  let exam = $state.raw<ExamRecord | null>(null);
  let submissions: SubmissionRecord[] = $state.raw([]);
  /** Every version's exercise links; a student is graded only on their own version's (issues #339, #348). */
  let allExercises: ExerciseRecord[] = $state.raw([]);
  /** Printed score boxes the viewer fills in (issue #187); null when the exam has no usable layout. */
  let scoreBoxes: ScoreBoxContext | null = $state.raw(null);

  let currentIndex = $derived($gradingStore.currentIndex);
  let currentSub = $derived(submissions[currentIndex]);

  /** The exercises a submission is graded on: its version's. */
  function exercisesFor(sub: SubmissionRecord | undefined): ExerciseRecord[] {
    if (!exam) return uniqueExercises(allExercises);
    return exercisesForSubmission(allExercises, exam, sub ?? {});
  }
  let exercises = $derived(exercisesFor(currentSub));
  /** Where the stepper stops for a submission: the scope's exercises, else every non-MC one (issue #367). */
  const filterFor = (sub: SubmissionRecord | undefined): TargetFilter => (scope && sub ? scope.keep(sub.id) : skipMc);
  let stepFilter = $derived(filterFor(currentSub));

  /** Keeps the stamp target inside the shown version: a target of another version's exercise would grade nothing. */
  function selectFirstTargetIfForeign(list: ExerciseRecord[], sub: SubmissionRecord | undefined) {
    const active = get(gradingStore).activeExerciseId;
    if (list.length > 0 && (!active || !list.some((ex) => ex.id === active))) selectTarget(stepTargets(list, filterFor(sub))[0]);
  }

  // Score-box layouts per version, loaded once each; the shown one follows the current student's version.
  const scoreBoxLoads = new Map<string, Promise<ScoreBoxContext | null>>();
  let scoreBoxVersion = $derived(exam ? versionIdOf(currentSub ?? {}, exam) : null);
  $effect(() => {
    const versionId = scoreBoxVersion;
    if (!versionId) return;
    let load = scoreBoxLoads.get(versionId);
    if (!load) {
      load = loadScoreBoxContext(examId, get(sessionStore).sessionKey, versionId);
      scoreBoxLoads.set(versionId, load);
    }
    scoreBoxes = null;
    void load.then((ctx) => {
      if (scoreBoxVersion === versionId) scoreBoxes = ctx;
    });
  });
  let scoreInputs = $derived($gradingStore.scoreInputs);

  let gradedCount = $derived(
    exercises.filter((ex) => scoreInputs[ex.id] !== null && scoreInputs[ex.id] !== undefined).length
  );
  let isFullyGraded = $derived(exercises.length > 0 && gradedCount === exercises.length);
  let sumGradedScores = $derived(
    Math.round(exercises.reduce((sum, ex) => sum + (scoreInputs[ex.id] ?? 0), 0) * 100) / 100
  );

  let totalMaxPoints = $derived(exercises.reduce((sum, ex) => sum + (ex.maxPoints || 0), 0));
  let gradedMaxPoints = $derived(
    exercises.reduce((sum, ex) => sum + (scoreInputs[ex.id] == null ? 0 : ex.maxPoints || 0), 0)
  );
  // Projected from the exercises scored so far: preliminary in the score card until every exercise is scored, then the final grade in the header too (issue #330).
  let gradeDetailSoFar = $derived(
    gradedCount > 0 && gradedMaxPoints > 0 ? calculateGradeDetail(sumGradedScores, gradedMaxPoints, exam?.gradingKey) : null
  );
  let calculatedGradeDetail = $derived(isFullyGraded ? gradeDetailSoFar : null);
  let calculatedGrade = $derived(
    calculatedGradeDetail
      ? { grade: calculatedGradeDetail.grade, label: calculatedGradeDetail.label }
      : null
  );

  onMount(async () => {
    await awaitSessionReady();
    if (!examId) return;
    if (!get(isUnlocked)) {
      await goto("/unlock");
      return;
    }
    const key = get(sessionStore).sessionKey;
    exam = (await loadExamEncrypted(examId, key)) || null;
    allExercises = await loadExamExercisesEncrypted(examId, key);
    reviewsReady = initReviews(examId);
    try {
      const all = await submissionRepository.getByExamId(examId, key);
      submissions = scope ? all.filter((s) => scope.submissionIds.has(s.id)) : all;
    } catch (err) {
      // An empty list would read as "no submissions for this exam".
      submissionsLoadError = translate("grading.page.submissionsLoadFailed", {
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    const targetId = page.url.searchParams.get('submissionId');
    if (targetId) {
      const idx = submissions.findIndex((s) => s.id === targetId);
      if (idx >= 0) gradingStore.setCurrentIndex(idx);
    }
    const targetExerciseId = page.url.searchParams.get('exerciseId');
    const shownSub = submissions[get(gradingStore).currentIndex];
    const shown = exercisesFor(shownSub);
    // Through the targets: an exercise with parts and no points of its own is never the target itself (issue #234).
    if (targetExerciseId) selectTarget(gradingTargets(shown).find((tg) => tg.exercise.id === targetExerciseId));
    selectFirstTargetIfForeign(shown, shownSub);
    if (submissions.length > 0) {
      await initExerciseScores(submissions[get(gradingStore).currentIndex]);
    }
  });

  /** Grading saves itself a few seconds after the last edit (issue #233): small, frequent saves lose little on a disruption. */
  const GRADING_AUTOSAVE_MS = 3000;
  const autosave = createAutosave({ run: saveCurrent, delayMs: GRADING_AUTOSAVE_MS });
  /** Bumped per edit, so a save marks clean only when nothing changed while it ran. */
  let editRev = 0;
  /** Set once the page is gone: a queued re-run must not save the reset store over the last student. */
  let disposed = false;
  let switching = false;

  const hasUnsaved = () => autosave.busy || get(gradingStore).isDirty;

  // Every edit (strokes, scores, parts, MC, overrides) while dirty schedules a save; loads change these while clean and schedule nothing.
  let lastEdit: unknown[] = [];
  const stopEditWatch = gradingStore.subscribe((s) => {
    const edit = [s.isDirty, s.currentStrokes, s.scoreInputs, s.partInputs, s.mcState, s.manualOverride];
    const changed = edit.some((v, i) => v !== lastEdit[i]);
    lastEdit = edit;
    if (s.isDirty && changed) {
      editRev++;
      autosave.schedule();
    }
  });

  // A tablet switching apps may never come back: save what is there.
  function onVisibilityChange() {
    if (document.visibilityState === "hidden" && hasUnsaved()) void autosave.flush();
  }
  onMount(() => {
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  // Leaving the page waits for the save; closing the tab asks while one is still open.
  let leaving = false;
  beforeNavigate((nav) => {
    if (leaving || !hasUnsaved()) return;
    if (nav.type === "leave") {
      void autosave.flush();
      nav.cancel();
      return;
    }
    const target = nav.to?.url;
    if (!target) return;
    nav.cancel();
    void autosave.flush().then(() => {
      if (get(autosave).state === "error" && !confirm(translate("common.unsavedChangesConfirm"))) return;
      leaving = true;
      void goto(target);
    });
  });

  onDestroy(() => {
    stopEditWatch();
    // The flush takes its snapshot synchronously, before the reset below.
    if (hasUnsaved()) void autosave.flush();
    disposed = true;
    gradingStore.reset();
    resetReviews();
  });

  /** Students' objections (issue #226) load beside the scores; a failure only hides the objections. */
  let reviewsReady: Promise<void> = Promise.resolve();

  /** The objection reply needs the scores stored first. */
  async function flushForReply() {
    await autosave.flush();
    if (get(autosave).state === "error") throw new Error(translate("review.bar.saveFailed"));
  }

  async function initExerciseScores(sub: SubmissionRecord) {
    void reviewsReady.then(() => showReview(examId, sub));
    // Overlapping loads (fast Next clicks) must not let an older one win.
    const seq = ++loadSeq;
    loadedFor = null;
    gradingStore.setManualOverride({});
    gradingStore.setScoreInputs({});
    gradingStore.setPartInputs({});
    gradingStore.setMcState({});
    gradingStore.markClean();
    const subExercises = exercisesFor(sub);
    selectFirstTargetIfForeign(subExercises, sub);
    const key = get(sessionStore).sessionKey;
    scoresLoadError = "";
    let existingScores: ExerciseScoreRecord[];
    try {
      existingScores = await scoreRepository.getBySubmissionId(examId, sub.id, key);
    } catch (err) {
      if (seq !== loadSeq) return;
      // Saving now would read every stored score as ungraded and delete it: block until a reload works.
      loadedScores = new Map();
      scoresLoadError = err instanceof Error ? err.message : String(err);
      return;
    }
    if (seq !== loadSeq) return;

    // Check strokes/annotations for exercises with active stamps. Read them from `sub` itself: the canvas loads the new submission's strokes asynchronously, so the store still holds the previous student's strokes at this point.
    let subStrokes: VectorStroke[];
    try {
      subStrokes = await loadStrokesFor(sub);
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[grade] annotations did not open:", err);
      loadedScores = new Map();
      scoresLoadError = translate("grading.page.annotationsUnreadable");
      return;
    }
    if (seq !== loadSeq) return;

    baseStrokes = subStrokes;
    const sheet = buildGradingSheet(sub.id, existingScores, subExercises, subStrokes);
    loadedScores = sheet.loadedScores;
    loadedFor = sub.id;
    // Typed scores are not stored as such; flag them so the viewer's recalculation keeps them.
    gradingStore.setManualOverride(sheet.manualOverride);
    gradingStore.setScoreInputs(sheet.scoreInputs);
    gradingStore.setPartInputs(sheet.partInputs);
    gradingStore.setMcState(sheet.mcState);
    // Edits made while the scores loaded could not save yet (scoresNotLoaded): save them now.
    if (get(gradingStore).isDirty) autosave.schedule();
  }

  /** Score rows as loaded for the current submission — lets a save keep an MC row it would otherwise have deleted (see saveCurrent). */
  let loadedScores = new Map<string, ExerciseScoreRecord>();
  let workspace: ReturnType<typeof GradingWorkspace> | undefined = $state();
  /** The marks of the stored layer the current submission's annotation IV names: what an AI agent's later changes are told apart from (issue #361). */
  let baseStrokes: VectorStroke[] = [];
  /** Submission the loaded sheet belongs to; a save under any other id is refused (issue #85). */
  let loadedFor: string | null = null;
  let loadSeq = 0;
  /** Set when the current submission's scores failed to load; saving is refused meanwhile. */
  let scoresLoadError = $state("");
  /** Set when the submission list failed to load: shown instead of the "no submissions" text. */
  let submissionsLoadError = $state("");

  /** @throws when the stored layer does not open: reading it as "no strokes" would let a save drop stamp-derived scores. */
  async function loadStrokesFor(sub: SubmissionRecord): Promise<VectorStroke[]> {
    const { sessionKey, fallbackSessionKey } = get(sessionStore);
    if (!sub.annotationCt || !sub.annotationIv || !sessionKey) return [];
    const bytes = await openAnnotation(sub.id, sub.annotationCt, sub.annotationIv, sessionKey, fallbackSessionKey);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function handleSubmissionHydrated(fullSub: SubmissionRecord) {
    const next = [...submissions];
    next[currentIndex] = fullSub;
    submissions = next;
  }

  /** Saves the current student's annotations and scores; throws for the autosave's status line. An AI agent's marks written meanwhile are merged in and the save runs once more (issue #361). */
  async function saveCurrent() {
    if (disposed || !currentSub) return;
    const sub = currentSub;
    try {
      await saveOnce(sub);
    } catch (err) {
      if (!(err instanceof AnnotationsChangedError)) throw err;
      await adoptServerLayer(sub);
      await saveOnce(sub);
    }
  }

  /** Shows the server's layer merged with this page's marks, and takes over the AI score rows that came with it, so the retry keeps them unconfirmed. */
  async function adoptServerLayer(sub: SubmissionRecord) {
    const { sessionKey, fallbackSessionKey } = get(sessionStore);
    if (!sessionKey) throw new Error(translate("grading.page.scoresNotLoaded"));
    const layer = await mergeServerLayer(examId, sub.id, get(gradingStore).currentStrokes, baseStrokes, { sessionKey, fallbackSessionKey });
    if (disposed || currentSub?.id !== sub.id || get(gradingStore).strokesSubmissionId !== sub.id) throw new Error(translate("grading.page.scoresNotLoaded"));
    sub.annotationCt = layer.fresh.annotationCt;
    sub.annotationIv = layer.fresh.annotationIv;
    sub.hasAnnotations = Boolean(layer.fresh.annotationCt);
    baseStrokes = layer.serverStrokes;
    const mcState = { ...get(gradingStore).mcState };
    for (const row of layer.agentRows) {
      // The page's own copy wins: it may hold the teacher's confirmation.
      if (isAgentSuggestion(mcState[row.exerciseId]?.omrMeta)) continue;
      mcState[row.exerciseId] = { selectedOptions: row.selectedOptions ?? [], omrMeta: row.omrMeta };
      loadedScores.set(row.exerciseId, row);
    }
    gradingStore.setMcState(mcState);
    workspace?.replaceStrokes(layer.merged);
    gradingStore.markDirty();
  }

  async function saveOnce(sub: SubmissionRecord) {
    const rev = editRev;
    // Snapshot everything this save writes: Next/Prev during the awaits below must not send the rest of the save (deletes, annotations, total) to the next student.
    const { currentStrokes: strokes, strokesSubmissionId } = get(gradingStore);
    // Strokes still from the previous student (scan not loaded yet) must neither be written here nor clear this student's own annotations: leave the annotation layer untouched.
    const ownsStrokes = strokesSubmissionId === sub.id;
    const subExercises = exercisesFor(sub);
    const values = new Map(subExercises.map((ex) => [ex.id, scoreInputs[ex.id] ?? null]));
    const mcState = get(gradingStore).mcState;
    // AI suggestions travel with the MC state: their confirmation lives only there until saved.
    const mc = carriedMcState(subExercises, mcState);
    const parts = get(gradingStore).partInputs;

    if (scoresLoadError) {
      throw new Error(translate("grading.page.scoresLoadFailed", { message: scoresLoadError }));
    }
    if (loadedFor !== sub.id) {
      throw new Error(translate("grading.page.scoresNotLoaded"));
    }
    // The layer this page started from: the server refuses the write when an AI agent changed it since (412).
    const ifAnnotationIv = ownsStrokes ? (sub.annotationIv ?? null) : undefined;
    // Encrypt annotations. "No strokes" and "no key" differ: saving without a session key must refuse, not silently clear the teacher's corrections.
    let clearAnnotations = false;
    if (!$sessionStore.sessionKey) {
      throw new Error(
        "Cannot save grading without a session key — unlock the session and try again.",
      );
    }
    if (ownsStrokes && strokes.length > 0) {
      const annJson = JSON.stringify(strokes);
      const encAnn = await sealAnnotation(sub.id, new TextEncoder().encode(annJson), $sessionStore.sessionKey);
      sub.annotationCt = encAnn.ct;
      sub.annotationIv = encAnn.iv;
      sub.hasAnnotations = true;
    } else if (ownsStrokes && (sub.annotationCt || sub.hasAnnotations)) {
      // Only a stored layer is cleared: every autosave of a mark-free student would otherwise put an empty entry into the trash.
      sub.annotationCt = undefined;
      sub.annotationIv = undefined;
      sub.hasAnnotations = false;
      clearAnnotations = true;
    }

    // One path for rows, total and the all-server total (M2); OMR rows are carried forward, never cleared.
    await saveSubmissionScores(
      examId,
      sub,
      subExercises.map((ex) => ex.id),
      values,
      { mc, existing: loadedScores, clearAnnotations, parts, ifAnnotationIv },
    );
    if (ownsStrokes) baseStrokes = strokes;
    submissions = submissions.map((s) => (s.id === sub.id ? { ...sub } : s));
    // An edit made while this save ran is saved by the autosave's next run.
    if (currentSub?.id === sub.id && rev === editRev) gradingStore.markClean();
  }

  /** Saves before a student switch; false keeps the current student (a failed save the teacher did not want to drop). */
  async function settleBeforeSwitch(confirmKey: "grading.page.unsavedNext" | "grading.page.unsavedPrev"): Promise<boolean> {
    if (!hasUnsaved()) return true;
    await autosave.flush();
    return get(autosave).state !== "error" || confirm(translate(confirmKey));
  }

  async function nextStudent() {
    if (switching) return;
    switching = true;
    try {
      if (!(await settleBeforeSwitch("grading.page.unsavedNext"))) return;
      if (scope) {
        nextInScope(scope);
        return;
      }
      if (currentIndex >= submissions.length - 1) {
        gradingStore.setShowLastSubModal(true);
        return;
      }
      // currentIndex derives from the store and changes on set: compute the target once.
      const target = currentIndex + 1;
      gradingStore.setCurrentIndex(target);
      void initExerciseScores(submissions[target]);
    } finally {
      switching = false;
    }
  }

  /** The AI review's Next: the next student with open suggestions, wrapping around, or back to the list when none are left. */
  function nextInScope(review: GradingScope) {
    const sub = submissions[currentIndex];
    const mcState = get(gradingStore).mcState;
    if (sub) review.settle(sub.id, Object.keys(mcState).filter((id) => isAgentSuggestion(mcState[id]?.omrMeta) && mcState[id]?.omrMeta?.reviewedAt));
    // currentIndex derives from the store and changes on set: compute the target once.
    const target = review.nextOpen(submissions.map((s) => s.id), currentIndex);
    if (target === null) {
      review.onDone();
      return;
    }
    gradingStore.setCurrentIndex(target);
    void initExerciseScores(submissions[target]);
  }

  async function prevStudent() {
    if (switching || currentIndex <= 0) return;
    switching = true;
    try {
      if (!(await settleBeforeSwitch("grading.page.unsavedPrev"))) return;
      const target = currentIndex - 1;
      gradingStore.setCurrentIndex(target);
      void initExerciseScores(submissions[target]);
    } finally {
      switching = false;
    }
  }

  function stayOnLastSub() {
    gradingStore.setShowLastSubModal(false);
  }

  /** Confirms the open AI suggestion of the active exercise, if there is one, and steps on (the AI review's "Confirm & next"). */
  export async function confirmAndNext(): Promise<void> {
    const state = get(gradingStore);
    // While the scan loads the store refuses the confirmation (its marks are not there yet): stepping on would leave the suggestion open unnoticed.
    if (!currentSub || state.strokesSubmissionId !== currentSub.id) return;
    const id = state.activeExerciseId;
    if (id && isUnconfirmedAgentScore(state.mcState[id]?.omrMeta)) {
      gradingStore.confirmAgentSuggestion(id);
      if (!get(gradingStore).mcState[id]?.omrMeta?.reviewedAt) return;
    }
    await workspace?.step(1);
  }

  async function retryScoresLoad() {
    if (!currentSub) return;
    // The reload resets the inputs; unsaved strokes stay, so keep the unsaved-changes prompt armed.
    const wasDirty = get(gradingStore).isDirty;
    await initExerciseScores(currentSub);
    if (wasDirty) gradingStore.markDirty();
  }
</script>

<!-- Once this device has shown a pen: no text selection or iOS callout outside fields, and palm taps near pen use are swallowed (a resting palm selected text on iPad Safari, issue #321). Mouse-only devices keep selecting text. -->
<div
  class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base text-content {$penSeenStore
    ? 'select-none [-webkit-touch-callout:none] [&_[contenteditable]]:select-text [&_input]:select-text [&_textarea]:select-text'
    : ''}"
  use:palmGuard={$penSeenStore}
>
  {#if submissionsLoadError}
    <Alert severity="danger" class="m-3 shrink-0">{submissionsLoadError}</Alert>
  {:else if submissions.length === 0}
    <EmptyState level="h1" title={$t("grading.page.empty")} class="py-16" />
  {:else}
    {#if scoresLoadError}
      <Alert severity="danger" class="m-3 shrink-0">
        {$t("grading.page.scoresLoadFailed", { message: scoresLoadError })}
        {#snippet actions()}
          <Button variant="outlined" severity="danger" size="sm" onClick={retryScoresLoad}>
            {$t("common.retry")}
          </Button>
        {/snippet}
      </Alert>
    {/if}
    {@render banner?.({ exercises, position: currentIndex + 1, total: submissions.length })}
    <GradingWorkspace
      bind:this={workspace}
      {examId}
      {exam}
      {submissions}
      {exercises}
      {currentIndex}
      {currentSub}
      {calculatedGrade}
      gradeDetail={gradeDetailSoFar}
      {isFullyGraded}
      {sumGradedScores}
      {gradedCount}
      {totalMaxPoints}
      {gradedMaxPoints}
      onSubmissionHydrated={handleSubmissionHydrated}
      saveStatus={$autosave}
      onPrev={prevStudent}
      onNext={nextStudent}
      onStayOnLastSub={stayOnLastSub}
      onFlush={flushForReply}
      {scoreBoxes}
      {stepFilter}
    />
  {/if}
</div>
