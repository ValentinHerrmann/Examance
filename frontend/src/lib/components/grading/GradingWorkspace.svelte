<script lang="ts">
  import type { ExamRecord, ExerciseRecord, SubmissionRecord } from "#lib/db/schema";
  import type { GradeDetail } from "#lib/analytics/gradingKey";
  import { gradingStore, type VectorStroke } from "#lib/grading/gradingStore";
  import GradingHeader from "./GradingHeader.svelte";
  import ZoomPageControls from "./ZoomPageControls.svelte";
  import AnnotationToolbar from "./AnnotationToolbar.svelte";
  import ScoreCard from "./ScoreCard.svelte";
  import SolutionPanel from "./SolutionPanel.svelte";
  import ExerciseStepper from "./ExerciseStepper.svelte";
  import ReviewReplyBar from "./ReviewReplyBar.svelte";
  import { minWidth } from "#lib/stores/viewport";
  import ScanCanvasViewer from "./ScanCanvasViewer.svelte";
  import ExerciseSwitchDialog from "./ExerciseSwitchDialog.svelte";
  import { t } from "#lib/i18n";
  import { faFlagCheckered } from "@fortawesome/free-solid-svg-icons";
  import { ConfirmDialog, HeroDialog } from "#lib/components/ui";
  import { gradingTargets, keepTargets, selectTarget, skipMc, stepActive, stepTargets, targetInputId, type TargetFilter } from "#lib/grading/gradingTargets";
  import { tick, untrack, type Snippet } from "svelte";
  import { agentUnitPart, isUnconfirmedAgentUnit } from "#lib/grading/agentSuggestions";
  import type { ScoreBoxContext } from "#lib/grading/scoreBoxes";
  import type { AutosaveStatus } from "#lib/utils/autosave";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { safeLocalStorage } from "#lib/utils/storage";
  import { isPlainShortcut } from "#lib/utils/shortcuts";
  import { SOLUTION_DEFAULT_SHARE, shareOf, solutionPanelWidth } from "#lib/grading/solutionLayout";
  import type { PassUnit } from "#lib/grading/exercisePass";

  interface Props {
    examId: string;
    exam: ExamRecord | null;
    submissions: SubmissionRecord[];
    exercises: ExerciseRecord[];
    currentIndex: number;
    currentSub: SubmissionRecord | undefined;
    /** Grade of the points so far; preliminary until `isFullyGraded` (issue #330). */
    gradeDetail: GradeDetail | null;
    isFullyGraded: boolean;
    sumGradedScores: number;
    gradedCount: number;
    totalMaxPoints: number;
    /** Maximum of the exercises scored so far (the preliminary grade's base). */
    gradedMaxPoints: number;
    /** The student's row with its annotation layer, read once for the session and the viewer. */
    readLayer: (sub: SubmissionRecord) => Promise<SubmissionRecord | null>;
    /** The autosave's "Saving… / Saved" state (issue #233). */
    saveStatus: AutosaveStatus;
    /** Student switches; resolve once the switch ran (or was refused). */
    onPrev: () => Promise<void>;
    onNext: () => Promise<void>;
    /** "Next ungraded" in the header; `nextUngradedDisabled` when no open student follows. */
    onNextUngraded?: () => void;
    nextUngradedDisabled?: boolean;
    onStayOnLastSub: () => void;
    /** Saves the pending score edits; rejects when that fails (the objection reply needs them stored). */
    onFlush: () => Promise<void>;
    scoreBoxes?: ScoreBoxContext | null;
    /** Exercises the stepper stops at; MC questions are skipped by default (issue #367). */
    stepFilter?: TargetFilter;
    /** The exercise pass's unit (issue #236): only its exercise shows, no total or grade; null = full review. */
    unit?: PassUnit | null;
    /** The header's back link (`GradingHeader`). */
    backHref: string;
    /** A pass's part of the header row and its main button (`GradingHeader` `lead`/`next`). */
    lead?: Snippet;
    next?: Snippet;
    /** A pass's slim line under the header row (the AI reason). */
    note?: Snippet;
    /** Enter in a pass: confirms the open AI suggestion and moves on. */
    onConfirm?: () => void;
    /** The score-box layout has finished loading. */
    layoutReady?: boolean;
  }

  let {
    examId,
    exam,
    submissions,
    exercises,
    currentIndex,
    currentSub,
    gradeDetail,
    isFullyGraded,
    sumGradedScores,
    gradedCount,
    totalMaxPoints,
    gradedMaxPoints,
    readLayer,
    saveStatus,
    onPrev,
    onNext,
    onNextUngraded,
    nextUngradedDisabled = false,
    onStayOnLastSub,
    onFlush,
    scoreBoxes = null,
    stepFilter = skipMc,
    unit = null,
    backHref,
    lead,
    next,
    note,
    onConfirm,
    layoutReady = false
  }: Props = $props();

  // A pass shows only its exercise: other scores and the grade would bias the points (issue #236).
  let cardExercises = $derived(unit ? exercises.filter((ex) => ex.id === unit.exerciseId) : exercises);
  let cardProps = $derived({
    examId,
    exercises: cardExercises,
    focus: unit !== null,
    currentSub,
    isFullyGraded,
    sumGradedScores,
    gradedCount,
    totalMaxPoints,
    gradedMaxPoints,
    gradeDetail,
    onStep: step,
    stepFilter,
    atFirstStudent: currentIndex === 0,
    onFlush,
    onRemark: (text: string) => viewerRef?.setRemark(text),
    onConfirmRemark: () => viewerRef?.confirmRemark(),
    class: "order-last md:order-none"
  });

  /* Controls on the teacher's chosen side (issue #328). */
  let side = $derived($capabilitiesStore?.gradingControlsSide ?? "left");

  let viewerRef: ReturnType<typeof ScanCanvasViewer> | undefined = $state();
  let switchDialog: ReturnType<typeof ExerciseSwitchDialog> | undefined = $state();

  // The scan keeps clear of the rail: Fit places the page beside the toolbox and the open score card (both 0 on phones, where the rail dissolves).
  let toolboxWidth = $state(0);
  let cardWidth = $state(0);
  let scoreCardCollapsed = $state(false);
  const RAIL_GAP = 8;
  let solutionWidth = $state(0);
  // Where the scores live from `md` (issue #237): a pass needs only its points field (header), the full review its card (rail, or a strip atop the open solution). Phones keep the sheet.
  const wide = minWidth("md");
  let cardMode = $derived.by((): "header" | "strip" | "rail" => {
    if (!$wide) return "rail";
    if (unit) return "header";
    return $gradingStore.solutionShown ? "strip" : "rail";
  });
  let openCard = $derived(cardMode !== "rail" || scoreCardCollapsed ? 0 : RAIL_GAP + cardWidth);
  let openSolution = $derived($gradingStore.solutionShown && solutionWidth > 0 ? RAIL_GAP + solutionWidth : 0);
  let railInset = $derived(toolboxWidth > 0 ? 12 + toolboxWidth + openCard + openSolution : 0);

  // Solution and scan are two columns beside the toolbox (issue #237): 40/60 by default, the share remembered per browser (`solutionLayout.ts`).
  const SOLUTION_SPLIT_KEY = "grading_solution_split";
  let areaWidth = $state(0);
  /** On a portrait tablet the scan starts right beside the rail: a one-line zoom bar would lie on it. */
  let wrapZoomBar = $derived(cardMode === "rail" && areaWidth > 0 && areaWidth < 1000);
  let solutionShare = $state(Number(safeLocalStorage.getItem(SOLUTION_SPLIT_KEY)) || SOLUTION_DEFAULT_SHARE);
  let columnsRoom = $derived(areaWidth - 12 - toolboxWidth - 2 * RAIL_GAP - 12);
  let panelWidth = $derived(solutionPanelWidth(columnsRoom, solutionShare));

  function resizeSolution(width: number) {
    if (columnsRoom > 0) solutionShare = shareOf(solutionPanelWidth(columnsRoom, shareOf(width, columnsRoom)), columnsRoom);
  }

  /** Saves the width and fits the page beside the panel once a resize is over. */
  async function endSolutionResize() {
    safeLocalStorage.setItem(SOLUTION_SPLIT_KEY, solutionShare.toFixed(3));
    await refitBesidePanel();
  }

  async function refitBesidePanel() {
    await tick();
    requestAnimationFrame(() => viewerRef?.fitToPage());
  }

  // The exercise stepper (issue #330): leaving the list at either end asks before switching the student.
  let wrap: 1 | -1 | null = $state(null);

  /** One step of the exercise stepper (its chevrons, Enter in a score field). */
  async function step(dir: 1 | -1) {
    const all = gradingTargets(exercises);
    const targets = keepTargets(all, stepFilter);
    const state = $gradingStore;
    const move = stepActive(all, targets, state.activeExerciseId, state.activePartLabel, dir);
    if (move.kind === "before") {
      // A pass moves on through the students without asking: one exercise is all there is to grade.
      if (currentIndex > 0 && unit) void onPrev();
      else if (currentIndex > 0) wrap = -1;
      return;
    }
    if (move.kind === "after") {
      if (unit) {
        void onNext();
        return;
      }
      // The last student: the end-of-submissions dialog answers instead.
      if (currentIndex >= submissions.length - 1) void onNext();
      else wrap = 1;
      return;
    }
    // Enter in a score field carries the focus along, so typing goes on with the next target.
    const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.id.startsWith("score-") && document.activeElement.id !== "score-stepper";
    const target = targets[move.index];
    selectTarget(target);
    await tick();
    const field = document.getElementById(targetInputId(target));
    field?.scrollIntoView({ block: "nearest" });
    if (typing && field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  }

  async function confirmWrap() {
    const dir = wrap;
    wrap = null;
    const before = currentIndex;
    await (dir === 1 ? onNext() : onPrev());
    // Always the first exercise, also when going back; a refused switch keeps the target.
    if (currentIndex !== before) selectTarget(stepTargets(exercises, stepFilter)[0]);
  }

  /** Replaces the loaded student's marks with a merged layer (`ScanCanvasViewer.replaceStrokes`). */
  export const replaceStrokes = (next: VectorStroke[]) => viewerRef?.replaceStrokes(next);

  /** The active exercise's AI suggestion is open: in a part pass only its part counts (issue #237). */
  function openSuggestion(): boolean {
    const id = $gradingStore.activeExerciseId ?? "";
    const ex = unit ? cardExercises.find((e) => e.id === id) : undefined;
    return isUnconfirmedAgentUnit($gradingStore.mcState[id]?.omrMeta, ex && unit ? agentUnitPart(ex, unit.partKey) : undefined);
  }

  /** ← → switch the student and Enter confirms an open AI suggestion in a pass (like the MC check); outside fields and dialogs only. */
  function navKey(e: KeyboardEvent): boolean {
    if (!isPlainShortcut(e, { allowRepeat: e.key === "ArrowLeft" || e.key === "ArrowRight" })) return false;
    if (e.key === "ArrowLeft") void onPrev();
    else if (e.key === "ArrowRight") void onNext();
    else if (e.key === "Enter" && onConfirm && !(e.target as HTMLElement | null)?.closest("button, a") && openSuggestion()) onConfirm();
    else return false;
    return true;
  }

  /** Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl+Y redo; a focused field keeps its own text undo. */
  function onKeydown(e: KeyboardEvent) {
    if (e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    // An open dialog keeps every grading shortcut, undo too (#461).
    if (target?.closest("input, textarea, select, [contenteditable]") || document.querySelector("[aria-modal='true']")) return;
    if (navKey(e)) {
      e.preventDefault();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    if (key !== "z" && !redo) return;
    e.preventDefault();
    if (redo) viewerRef?.redo();
    else viewerRef?.undo();
  }

  // Opening or closing the solution panel moves the page's room: fit it again (not on mount, where the viewer fits itself).
  let solutionWasShown: boolean | null = null;
  $effect.pre(() => {
    const shown = $gradingStore.solutionShown;
    untrack(() => {
      if (solutionWasShown !== null && shown !== solutionWasShown) void refitBesidePanel();
      solutionWasShown = shown;
    });
  });
</script>

<svelte:window onkeydown={onKeydown} />

<!-- One set of card props for both places it can sit (rail or the solution's strip, issue #237). -->
{#snippet stripCard()}
  <ScoreCard {...cardProps} bind:collapsed={scoreCardCollapsed} strip />
{/snippet}

<!-- A pass from `md`: the points field of the active part sits in the header, its objection on the line below (issue #237). -->
{#snippet passScore()}
  <ExerciseStepper exercises={cardExercises} onStep={step} {stepFilter} atFirstStudent={currentIndex === 0} withInput details chevrons={stepTargets(cardExercises, stepFilter).length > 1} />
{/snippet}

{#snippet passNote()}
  {@render note?.()}
  <!-- No padding of its own: without an objection the bar renders nothing and the line takes no room. -->
  <div class="bg-surface-sunken px-3">
    <ReviewReplyBar {examId} sub={currentSub} exercises={cardExercises} {onFlush} held />
  </div>
{/snippet}

<GradingHeader
  {exam}
  {currentIndex}
  submissionsLength={submissions.length}
  {currentSub}
  {unit}
  {backHref}
  {lead}
  {next}
  score={cardMode === "header" ? passScore : undefined}
  note={cardMode === "header" ? passNote : note}
  {saveStatus}
  {onPrev}
  {onNext}
  {onNextUngraded}
  {nextUngradedDisabled}
/>

<!-- `flex-1 min-h-0` rather than a viewport-height magic number: the grade page root is a flex column that fills the space above the footer. From `md` the scan takes the whole card and the controls float on the teacher's side (issue #328): a rail with the toolbox and the score card, the bottom bar below it (issue #330). On phones the rail dissolves (`contents`): toolbox strip above the scan, bottom bar and score sheet below it. -->
<div class="box-border flex min-h-0 w-full flex-1 flex-col overflow-hidden" data-controls-side={side}>
  <div class="relative flex min-h-0 w-full min-w-0 flex-1 flex-col gap-1 overflow-hidden bg-surface-sunken p-1 md:gap-0 md:p-0" bind:clientWidth={areaWidth}>
    <div
      class="contents md:pointer-events-none md:absolute md:top-3 md:z-40 md:flex md:gap-2 {wrapZoomBar ? 'md:bottom-28' : 'md:bottom-16'} {side === 'right' ? 'md:right-3 md:flex-row-reverse' : 'md:left-3'}"
      data-grading-rail
    >
      <div class="contents md:pointer-events-auto md:block md:h-full" bind:clientWidth={toolboxWidth}>
        <AnnotationToolbar onClear={() => viewerRef?.clearAnnotations()} {side} />
      </div>
      {#if $gradingStore.solutionShown}
        <!-- Solution and scan are two columns (issue #237); in the full review the score card becomes a strip atop the solution. Above the scan on phones. -->
        <div class="contents md:pointer-events-auto md:block md:h-full" bind:clientWidth={solutionWidth}>
          <SolutionPanel {exercises} exerciseId={unit?.exerciseId ?? null} width={panelWidth} {side} onResize={resizeSolution} onResizeEnd={endSolutionResize} top={cardMode === "strip" ? stripCard : undefined} />
        </div>
      {/if}
      {#if cardMode === "rail"}
        <div class="contents md:pointer-events-auto md:block md:h-full" bind:clientWidth={cardWidth}>
          <ScoreCard {...cardProps} bind:collapsed={scoreCardCollapsed} />
        </div>
      {/if}
    </div>

    <ScanCanvasViewer
      bind:this={viewerRef}
      {examId}
      submission={currentSub}
      nextSubmission={submissions[currentIndex + 1]}
      {exercises}
      {readLayer}
      {scoreBoxes}
      {unit}
      {layoutReady}
      {side}
      inset={railInset}
      onAskTarget={(question) => switchDialog?.ask(question) ?? null}
    />

    <ZoomPageControls
      onUndo={() => viewerRef?.undo()}
      onRedo={() => viewerRef?.redo()}
      onZoomOut={() => viewerRef?.zoomOut()}
      onZoomIn={() => viewerRef?.zoomIn()}
      onResetZoom={() => viewerRef?.resetZoom()}
      {side}
      wrap={wrapZoomBar}
    />
  </div>
</div>

<ConfirmDialog
  open={wrap !== null}
  title={wrap === -1 ? $t("grading.stepper.prevStudentTitle") : $t("grading.stepper.nextStudentTitle")}
  message={wrap === -1 ? $t("grading.stepper.prevStudentBody") : $t("grading.stepper.nextStudentBody")}
  confirmText={wrap === -1 ? $t("grading.actions.prev") : $t("grading.actions.next")}
  cancelText={$t("grading.stepper.stay")}
  role="dialog"
  onConfirm={confirmWrap}
  onCancel={() => (wrap = null)}
/>

<ExerciseSwitchDialog bind:this={switchDialog} />

<HeroDialog
  open={$gradingStore.showLastSubModal}
  icon={faFlagCheckered}
  tone="info"
  title={$t("grading.lastSubmission.title")}
  body={$t("grading.lastSubmission.body")}
  primary={{ label: $t("grading.lastSubmission.backToOverview"), href: backHref }}
  secondary={{ label: $t("grading.lastSubmission.stayHere"), onClick: onStayOnLastSub }}
/>
