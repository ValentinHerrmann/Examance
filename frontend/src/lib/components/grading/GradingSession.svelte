<script lang="ts" module>
  import { errorText } from "#lib/utils/errorText";
  import type { PassUnit } from "#lib/grading/exercisePass";

  /** An exercise pass (issue #236): these students in this order, the stepper only at the unit's targets, and nothing of the other exercises shown; absent = every student, MC skipped. */
  export interface GradingScope {
    /** Every student with the exercise, in the exam's order (graded ones keep their place). */
    order: readonly string[];
    /** Of them, those still open when the pass started, kept current by the saves here; null = no "Next ungraded" (an objection pass walks only open objections). */
    open: readonly string[] | null;
    /** Student to open first (by id: the session reads the submissions again, and a missing one must not shift the start); null = the first. */
    startId: string | null;
    unit: PassUnit;
    /** Called instead of the end-of-submissions dialog when Next leaves the last student. */
    onDone: () => void;
  }
</script>

<script lang="ts">
  // One grading flow (issues #236, #368): the full review of the grade route and every exercise pass (grading, AI review, objections) run it; `scope` narrows it to one exercise.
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
  import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
  import { annotationWrite, loadSubmissionStrokes } from "#lib/grading/annotationLayer";
  import { examTotals } from "#lib/grading/examTotals";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { sessionStore, isUnlocked, awaitSessionReady } from "#lib/stores/session";
  import { get } from "svelte/store";
  import { gradingStore, type GradingState, type McAnswerState, type VectorStroke } from "#lib/grading/gradingStore";
  import type { PartScores } from "#lib/grading/partScores";
  import { agentUnitPart, isAgentSuggestion, isUnconfirmedAgentUnit } from "#lib/grading/agentSuggestions";
  import { gradingTargets, selectTarget, skipMc, stepTargets, type TargetFilter } from "#lib/grading/gradingTargets";
  import { nextOpenIndex, studentNeedsGrading, unitKeeps, unitNeedsGrading } from "#lib/grading/exercisePass";
  import { fullReviewWalk } from "#lib/grading/exercisePassLoad";
  import { saveSubmissionScores } from "#lib/grading/scoreService";
  import { carriedMcState } from "#lib/grading/gradingSheet";
  import { OpenSheet } from "#lib/grading/openSheet";
  import { now } from "#lib/grading/scoreVersions";
  import { isSaveConflict } from "#lib/utils/saveConflict";
  import { mergeServerLayer } from "#lib/grading/annotationMerge";
  import { AnnotationsChangedError } from "#lib/repositories/submissionRepository";
  import AgentLayerNotice from "#lib/components/grading/AgentLayerNotice.svelte";
  import GradingWorkspace from "#lib/components/grading/GradingWorkspace.svelte";
  import { loadScoreBoxContext, type ScoreBoxContext } from "#lib/grading/scoreBoxes";
  import { t, translate } from "#lib/i18n";
  import { askConfirm } from "#lib/stores/appDialogs";
  import { Alert, Button, EmptyState } from "#lib/components/ui";
  import { palmGuard } from "#lib/components/grading/palmGuard";
  import { penSeenStore } from "#lib/stores/penInput";
  import { createAutosave } from "#lib/utils/autosave";
  import { createKeyedOnce } from "#lib/utils/keyedOnce";
  import { fullReviewStartHref } from "#lib/utils/links";
  import { initReviews, resetReviews, showReview } from "#lib/sharing/reviewService";
  import { exercisesForSubmission, uniqueExercises, versionIdOf } from "#lib/exam/versions";

  interface Props {
    examId: string;
    scope?: GradingScope;
    /** The full review opens at the first student who still needs grading (else at the first). */
    ungraded?: boolean;
    /** The header's back link; default the Whole exams start page. */
    backHref?: string;
    /** A pass's part of the header row and its main button (`GradingHeader` `lead`/`next`). */
    lead?: Snippet;
    next?: Snippet;
    /** A pass's slim line under the header row (the AI reason). */
    note?: Snippet;
  }

  let { examId, scope, ungraded = false, backHref, lead, next, note }: Props = $props();

  // Raw: these records go straight back to repositories (currentSub is saved as-is).
  let exam = $state.raw<ExamRecord | null>(null);
  let submissions: SubmissionRecord[] = $state.raw([]);
  /** Every version's exercise links; a student is graded only on their own version's (issues #339, #348). */
  let allExercises: ExerciseRecord[] = $state.raw([]);
  /** Printed score boxes the viewer fills in (issue #187); null when the exam has no usable layout. */
  let scoreBoxes: ScoreBoxContext | null = $state.raw(null);
  /** The shown version's layout has loaded (null `scoreBoxes` then means none): a pass says why it shows whole pages. */
  let layoutReady = $state(false);

  let currentIndex = $derived($gradingStore.currentIndex);
  let currentSub = $derived(submissions[currentIndex]);
  /** Students that still need grading (the pass's unit, or any exercise in the full review); "Next ungraded" jumps to the next one, never wrapping around. */
  let openIds = $state.raw<ReadonlySet<string>>(new Set());
  let nextOpenAt = $derived(nextOpenIndex(submissions.map((s) => s.id), openIds, currentIndex));

  /** The exercises a submission is graded on: its version's. */
  function exercisesFor(sub: SubmissionRecord | undefined): ExerciseRecord[] {
    if (!exam) return uniqueExercises(allExercises);
    return exercisesForSubmission(allExercises, exam, sub ?? {});
  }
  let exercises = $derived(exercisesFor(currentSub));
  /** Where the stepper stops: the pass's unit, else every non-MC exercise (issue #367). */
  let stepFilter = $derived<TargetFilter>(scope ? unitKeeps(scope.unit) : skipMc);

  /** Keeps the stamp target inside the shown version (a target of another version's exercise would grade nothing); a pass starts every student on the unit's first target. */
  function selectFirstTargetIfForeign(list: ExerciseRecord[]) {
    const active = get(gradingStore).activeExerciseId;
    if (list.length > 0 && (scope || !active || !list.some((ex) => ex.id === active))) selectTarget(stepTargets(list, stepFilter)[0]);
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
    layoutReady = false;
    void load.then((ctx) => {
      if (scoreBoxVersion !== versionId) return;
      scoreBoxes = ctx;
      layoutReady = true;
    });
  });
  let scoreInputs = $derived($gradingStore.scoreInputs);

  // Projected from the exercises scored so far: preliminary in the score card until every exercise is scored, then the final grade in the header too (issue #330).
  let totals = $derived(examTotals(exercises, exercises.map((ex) => scoreInputs[ex.id]), exam?.gradingKey));
  let gradedCount = $derived(totals.gradedCount);
  let isFullyGraded = $derived(totals.isComplete);
  let sumGradedScores = $derived(totals.score);
  let totalMaxPoints = $derived(totals.maxPoints);
  let gradedMaxPoints = $derived(totals.gradedMaxPoints);
  let gradeDetailSoFar = $derived(totals.gradeSoFar);
  let calculatedGradeDetail = $derived(totals.grade);
  let calculatedGrade = $derived(
    calculatedGradeDetail
      ? { grade: calculatedGradeDetail.grade, label: calculatedGradeDetail.label }
      : null
  );

  onMount(async () => {
    await awaitSessionReady();
    if (!examId || disposed) return;
    if (!get(isUnlocked)) {
      await goto("/unlock");
      return;
    }
    const key = get(sessionStore).sessionKey;
    // Independent reads run together (issue #414); the list carries no scans and no annotation layers, each student's layer comes when it opens (loadSubmissionStrokes).
    const subsRead = submissionRepository.getByExamId(examId, key);
    const scoresRead = scope ? null : scoreRepository.getByExamId(examId, key);
    // Handled where they are awaited; these keep a failed exam read from leaving them unhandled.
    subsRead.catch(() => undefined);
    scoresRead?.catch(() => undefined);
    try {
      // Inside the try: a failed exam read must not show "no submissions" (#461).
      const [loadedExam, loadedExercises] = await Promise.all([loadExamEncrypted(examId, key), loadExamExercisesEncrypted(examId, key)]);
      if (disposed) return;
      exam = loadedExam || null;
      allExercises = loadedExercises;
      reviewsReady = initReviews(examId);
      const all = await subsRead;
      const byId = new Map(all.map((s) => [s.id, s]));
      // The full review walks the same exam-wide order as every pass.
      const walk = scope ? { order: scope.order, open: new Set(scope.open ?? []) } : await fullReviewWalk(examId, exam, allExercises, all, scoresRead);
      // A page left meanwhile must not set the next grade page's store.
      if (disposed) return;
      submissions = walk.order.map((id) => byId.get(id)).filter((s) => s !== undefined);
      openIds = walk.open;
      let first = scope?.startId ? submissions.findIndex((s) => s.id === scope.startId) : 0;
      if (!scope && ungraded) first = nextOpenIndex(submissions.map((s) => s.id), walk.open, -1);
      gradingStore.setCurrentIndex(Math.max(0, Math.min(first, submissions.length - 1)));
    } catch (err) {
      if (disposed) return;
      // An empty list would read as "no submissions for this exam".
      submissionsLoadError = translate("grading.page.submissionsLoadFailed", {
        message: errorText(err),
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
    selectFirstTargetIfForeign(shown);
    if (submissions.length > 0) {
      await initExerciseScores(submissions[get(gradingStore).currentIndex]);
    }
  });

  /** After a save: whether the saved student still needs grading, from the values just written. */
  function updateOpen(sub: SubmissionRecord, subExercises: ExerciseRecord[], values: Map<string, number | null>, parts: Record<string, PartScores>, mcState: Record<string, McAnswerState>) {
    const rowOf = (ex: ExerciseRecord) => ({ exerciseId: ex.id, score: values.get(ex.id) ?? undefined, partScores: parts[ex.id], omrMeta: mcState[ex.id]?.omrMeta });
    const unitEx = scope ? subExercises.find((ex) => ex.id === scope.unit.exerciseId) : undefined;
    const open = scope ? !!unitEx && unitNeedsGrading(unitEx, scope.unit, rowOf(unitEx)) : studentNeedsGrading(subExercises, subExercises.map(rowOf));
    if (open === openIds.has(sub.id)) return;
    const nextOpen = new Set(openIds);
    if (open) nextOpen.add(sub.id);
    else nextOpen.delete(sub.id);
    openIds = nextOpen;
  }

  /** Grading saves itself a few seconds after the last edit (issue #233): small, frequent saves lose little on a disruption. */
  const GRADING_AUTOSAVE_MS = 3000;
  const autosave = createAutosave({
    run: () => saveCurrent(),
    delayMs: GRADING_AUTOSAVE_MS,
    conflict: { rebase: () => rebase().then(() => undefined), reload: reloadStored },
  });
  /** Bumped per edit, so a save marks clean only when nothing changed while it ran. */
  let editRev = 0;
  /** Set once the page is gone: a queued re-run must not save the reset store over the last student. */
  let disposed = false;
  /** The last student and their sheet as the page left them: a save re-run after destroy writes these, not the reset store (#461). */
  let final: { sub: SubmissionRecord; state: GradingState } | null = null;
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
    void autosave.flush().then(async () => {
      if (get(autosave).state === "error" && !(await askConfirm(translate("common.unsavedChangesConfirm"), { severity: "danger" }))) return;
      leaving = true;
      void goto(target);
    });
  });

  onDestroy(() => {
    stopEditWatch();
    // A running save re-runs after it ends, when the store below is already reset: it saves this snapshot instead.
    if (hasUnsaved() && currentSub) final = { sub: currentSub, state: get(gradingStore) };
    if (final) void autosave.flush();
    // A question left open is given up with the page, or closing the tab would warn forever.
    autosave.dispose();
    disposed = true;
    // A score load still running must not fill the reset store.
    loadSeq++;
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
    sheet.clear();
    checkedLayer = null;
    const subExercises = exercisesFor(sub);
    selectFirstTargetIfForeign(subExercises);
    const key = get(sessionStore).sessionKey;
    scoresLoadError = "";
    gradingStore.setScoresLoadFailed(false);
    let existingScores: ExerciseScoreRecord[];
    const readAt = now();
    try {
      existingScores = await scoreRepository.getBySubmissionId(examId, sub.id, key);
    } catch (err) {
      if (seq !== loadSeq) return;
      // Saving now would read every stored score as ungraded and delete it: block until a reload works.
      scoresLoadError = errorText(err);
      gradingStore.setScoresLoadFailed(true);
      return;
    }
    if (seq !== loadSeq) return;

    // Check strokes/annotations for exercises with active stamps. Read them from `sub` itself: the canvas loads the new submission's strokes asynchronously, so the store still holds the previous student's strokes at this point.
    let subStrokes: VectorStroke[];
    try {
      subStrokes = await loadSubmissionStrokes(sub, readLayer, get(sessionStore));
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[grade] annotations did not open:", err);
      scoresLoadError = translate("grading.page.annotationsUnreadable");
      gradingStore.setScoresLoadFailed(true);
      return;
    }
    if (seq !== loadSeq) return;

    baseStrokes = subStrokes;
    sheet.open(sub.id, existingScores, readAt, subExercises, subStrokes);
    // Anything marked dirty while the scores loaded could not save yet (scoresNotLoaded): save it now.
    if (get(gradingStore).isDirty) autosave.schedule();
  }

  /** Goes on with this page's changes over the rows stored meanwhile (the next save then writes them); false when *silent* and the teacher has to be asked. */
  async function rebase(silent = false): Promise<boolean> {
    const sub = disposed ? final?.sub : currentSub;
    if (!sub) return false;
    const readAt = now();
    const rows = await scoreRepository.getBySubmissionId(examId, sub.id, get(sessionStore).sessionKey);
    const state = final?.state ?? get(gradingStore);
    const strokes = state.strokesSubmissionId === sub.id ? state.currentStrokes : baseStrokes;
    const inputs = sheet.rebase(rows, readAt, exercisesFor(sub), strokes, state, { suggestionsOnly: silent, hidden: disposed });
    // After leaving, the store is reset: the snapshot is what gets saved.
    if (inputs && final) final = { sub, state: { ...final.state, ...inputs } };
    return inputs !== null;
  }

  /** Drops this page's unsaved changes and shows the points and marks as stored. */
  async function reloadStored(): Promise<void> {
    const sub = currentSub;
    if (disposed || !sub) return;
    const fresh = await submissionRepository.getById(examId, sub.id, get(sessionStore).sessionKey, { scan: false });
    if (!fresh) throw new Error(translate("grading.page.scoresNotLoaded"));
    const stored = { ...fresh, hasAnnotations: Boolean(fresh.annotationCt) };
    submissions = submissions.map((s) => (s.id === sub.id ? stored : s));
    layerReads.forget();
    await initExerciseScores(stored);
    if (scoresLoadError) throw new Error(scoresLoadError);
    workspace?.replaceStrokes(baseStrokes);
    gradingStore.markClean();
  }

  const sheet = new OpenSheet();
  let workspace: ReturnType<typeof GradingWorkspace> | undefined = $state();
  /** The marks of the stored layer the current submission's annotation IV names: what an AI agent's later changes are told apart from (issue #361). */
  let baseStrokes: VectorStroke[] = [];
  let loadSeq = 0;
  /** The sheet the teacher marked as looked through (`AgentLayerNotice`), until a save has stored it; no other change counts. */
  let checkedLayer: string | null = null;
  /** Set when the current submission's scores failed to load; saving is refused meanwhile. */
  let scoresLoadError = $state("");
  /** Set when the submission list failed to load: shown instead of the "no submissions" text. */
  let submissionsLoadError = $state("");

  // One read of a student's layer, shared by the score load and the viewer: two reads could straddle an AI agent's write and disagree (#461).
  const layerReads = createKeyedOnce<SubmissionRecord | null>({ keepLast: true });

  /** The student's row with its annotation layer (no scan); fills the list row once, so the save's compare-and-set names the layer the strokes came from. */
  async function readLayer(sub: SubmissionRecord): Promise<SubmissionRecord | null> {
    const layer = await layerReads.run(sub.id, () => submissionRepository.getById(examId, sub.id, get(sessionStore).sessionKey, { scan: false }));
    const index = submissions.findIndex((s) => s.id === sub.id);
    const row = submissions[index];
    // A row already filled (and maybe saved since) is never set back to this read.
    if (layer && row && !row.annotationCt && row.hasAnnotations !== false) {
      const next = [...submissions];
      next[index] = { ...layer, hasAnnotations: Boolean(layer.annotationCt) };
      submissions = next;
    }
    return layer;
  }

  /** Saves the current student's annotations and scores; throws for the autosave's status line. An AI agent's marks written meanwhile are merged in and the save runs once more (issue #361). */
  async function saveCurrent(again = false): Promise<void> {
    const sub = disposed ? final?.sub : currentSub;
    if (!sub) return;
    try {
      await saveOnce(sub);
    } catch (err) {
      if (isSaveConflict(err)) {
        // Suggestions of an AI agent join the sheet; anything else is the teacher's decision (the autosave asks).
        if (again || !(await rebase(true))) throw err;
        return saveCurrent(true);
      }
      if (!(err instanceof AnnotationsChangedError)) throw err;
      await adoptServerLayer(sub);
      await saveOnce(sub);
    }
  }

  /** Shows the server's layer merged with this page's marks, and takes over the AI score rows that came with it, so the retry keeps them unconfirmed. */
  async function adoptServerLayer(sub: SubmissionRecord) {
    const { sessionKey, fallbackSessionKey } = get(sessionStore);
    if (!sessionKey) throw new Error(translate("grading.page.scoresNotLoaded"));
    const readAt = now();
    const layer = await mergeServerLayer(examId, sub.id, get(gradingStore).currentStrokes, baseStrokes, { sessionKey, fallbackSessionKey });
    if (disposed || currentSub?.id !== sub.id || get(gradingStore).strokesSubmissionId !== sub.id) throw new Error(translate("grading.page.scoresNotLoaded"));
    sub.annotationCt = layer.fresh.annotationCt;
    sub.annotationIv = layer.fresh.annotationIv;
    sub.hasAnnotations = Boolean(layer.fresh.annotationCt);
    // The marks that came with it are new to the teacher.
    sub.annotationAgentAt = layer.fresh.annotationAgentAt;
    checkedLayer = null;
    baseStrokes = layer.serverStrokes;
    const mcState = { ...get(gradingStore).mcState };
    for (const row of layer.agentRows) {
      // The page's own copy wins: it may hold the teacher's confirmation.
      if (isAgentSuggestion(mcState[row.exerciseId]?.omrMeta)) continue;
      mcState[row.exerciseId] = { selectedOptions: row.selectedOptions ?? [], omrMeta: row.omrMeta };
      sheet.adopt(row, readAt);
    }
    gradingStore.setMcState(mcState);
    workspace?.replaceStrokes(layer.merged);
    gradingStore.markDirty();
  }

  async function saveOnce(sub: SubmissionRecord) {
    const rev = editRev;
    // Snapshot everything this save writes: Next/Prev during the awaits below must not send the rest of the save (deletes, annotations, total) to the next student.
    const state = final?.state ?? get(gradingStore);
    const { currentStrokes: strokes, strokesSubmissionId } = state;
    // Strokes still from the previous student (scan not loaded yet) must neither be written here nor clear this student's own annotations: leave the annotation layer untouched.
    const ownsStrokes = strokesSubmissionId === sub.id;
    const subExercises = exercisesFor(sub);
    const values = new Map(subExercises.map((ex) => [ex.id, state.scoreInputs[ex.id] ?? null]));
    const mcState = state.mcState;
    // AI suggestions travel with the MC state: their confirmation lives only there until saved.
    const mc = carriedMcState(subExercises, mcState);
    const parts = state.partInputs;

    if (scoresLoadError) {
      throw new Error(translate("grading.page.scoresLoadFailed", { message: scoresLoadError }));
    }
    if (sheet.loadedFor !== sub.id) {
      throw new Error(translate("grading.page.scoresNotLoaded"));
    }
    // The layer this page started from: the server refuses the write when an AI agent changed it since (412).
    const ifAnnotationIv = ownsStrokes ? (sub.annotationIv ?? null) : undefined;
    // "No strokes" and "no key" differ: saving without a session key must refuse, not silently clear the teacher's corrections.
    if (!$sessionStore.sessionKey) {
      throw new Error(translate("grading.page.saveLocked"));
    }
    const annotationsChecked = checkedLayer === sub.id;
    // The new layer reaches `sub` only through a successful save: a failed one must leave the stored IV and "has marks" for the retry.
    const { annotation, clearAnnotations } = await annotationWrite(sub, strokes, ownsStrokes, $sessionStore.sessionKey, annotationsChecked);

    // One path for rows, total and the all-server total (M2); OMR rows are carried forward, never cleared.
    await saveSubmissionScores(
      examId,
      sub,
      subExercises.map((ex) => ex.id),
      values,
      { mc, existing: sheet.loadedScores, read: sheet.read, clearAnnotations, parts, ifAnnotationIv, annotation, annotationsChecked },
    );
    if (ownsStrokes) baseStrokes = strokes;
    sheet.saved = state;
    if (annotationsChecked) checkedLayer = null;
    if (scope?.open !== null) updateOpen(sub, subExercises, values, parts, mcState);
    submissions = submissions.map((s) => (s.id === sub.id ? { ...sub } : s));
    // An edit made while this save ran is saved by the autosave's next run.
    if (currentSub?.id === sub.id && rev === editRev) gradingStore.markClean();
  }

  /** Saves before a student switch; false keeps the current student (a failed save the teacher did not want to drop). */
  async function settleBeforeSwitch(confirmKey: "grading.page.unsavedNext" | "grading.page.unsavedPrev"): Promise<boolean> {
    if (!hasUnsaved()) return true;
    await autosave.flush();
    if (get(autosave).state !== "error") return true;
    if (!(await askConfirm(translate(confirmKey), { severity: "danger" }))) return false;
    // The next student must not inherit the question about this one.
    gradingStore.markClean();
    autosave.discard();
    return true;
  }

  async function nextStudent() {
    if (switching) return;
    switching = true;
    try {
      if (!(await settleBeforeSwitch("grading.page.unsavedNext"))) return;
      if (currentIndex >= submissions.length - 1) {
        if (scope) scope.onDone();
        else gradingStore.setShowLastSubModal(true);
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

  /** Jumps past graded students to the next one who still needs grading (header button "Next ungraded"). */
  async function nextUngraded() {
    if (switching || nextOpenAt < 0) return;
    switching = true;
    try {
      if (!(await settleBeforeSwitch("grading.page.unsavedNext"))) return;
      // Recomputed after the save: it may have changed which students are open.
      const target = nextOpenIndex(submissions.map((s) => s.id), openIds, currentIndex);
      if (target < 0) return;
      gradingStore.setCurrentIndex(target);
      void initExerciseScores(submissions[target]);
    } finally {
      switching = false;
    }
  }

  function stayOnLastSub() {
    gradingStore.setShowLastSubModal(false);
  }

  /** Confirms the open AI suggestion of the active exercise (only the unit's part in a part pass, issue #237), if there is one, and moves to the next student (the pass's "Confirm and next", Enter). */
  export async function confirmAndNext(): Promise<void> {
    const state = get(gradingStore);
    // While the scan loads the store refuses the confirmation (its marks are not there yet): stepping on would leave the suggestion open unnoticed.
    if (!currentSub || state.strokesSubmissionId !== currentSub.id) return;
    const id = state.activeExerciseId;
    const ex = exercises.find((e) => e.id === id);
    const part = ex ? agentUnitPart(ex, scope?.unit.partKey ?? null) : undefined;
    if (id && isUnconfirmedAgentUnit(state.mcState[id]?.omrMeta, part)) {
      gradingStore.confirmAgentSuggestion(id, part);
      if (isUnconfirmedAgentUnit(get(gradingStore).mcState[id]?.omrMeta, part)) return;
    }
    await nextStudent();
  }

  async function retryScoresLoad() {
    if (!currentSub) return;
    // The reload resets the inputs; unsaved strokes stay, so keep the unsaved-changes prompt armed.
    const wasDirty = get(gradingStore).isDirty;
    layerReads.forget();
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
    <AgentLayerNotice sub={currentSub} onConfirm={() => { checkedLayer = currentSub.id; gradingStore.markDirty(); }} />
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
      {readLayer}
      saveStatus={$autosave}
      onPrev={prevStudent}
      onNext={nextStudent}
      onNextUngraded={scope?.open === null ? undefined : () => void nextUngraded()}
      nextUngradedDisabled={nextOpenAt < 0}
      onStayOnLastSub={stayOnLastSub}
      onFlush={flushForReply}
      {scoreBoxes}
      {stepFilter}
      unit={scope?.unit ?? null}
      backHref={backHref ?? fullReviewStartHref(examId)}
      {lead}
      {next}
      {note}
      onConfirm={scope ? () => void confirmAndNext() : undefined}
      {layoutReady}
    />
  {/if}
</div>
