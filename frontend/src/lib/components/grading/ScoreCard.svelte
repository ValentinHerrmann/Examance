<script lang="ts">
  import type { ExerciseRecord, SubmissionRecord } from "#lib/db/schema";
  import type { GradeDetail } from "#lib/analytics/gradingKey";
  import type { TargetFilter } from "#lib/grading/gradingTargets";
  import { t } from "#lib/i18n";
  import { untrack } from "svelte";
  import { safeLocalStorage } from "#lib/utils/storage";
  import { minWidth } from "#lib/stores/viewport";
  import { faChevronDown, faChevronUp } from "@fortawesome/free-solid-svg-icons";
  import { Button } from "#lib/components/ui";
  import GradeSummaryCard from "./GradeSummaryCard.svelte";
  import ScoreEntry from "./ScoreEntry.svelte";
  import ReviewReplyBar from "./ReviewReplyBar.svelte";
  import ExerciseStepper from "./ExerciseStepper.svelte";
  import ClosingRemarkField from "./ClosingRemarkField.svelte";

  /** The grading view's score card (issue #330): floating beside the toolbox from `md`, a bottom sheet on phones; collapses to its summary and the current target's score. */
  interface Props {
    examId: string;
    exercises: ExerciseRecord[];
    currentSub: SubmissionRecord | undefined;
    isFullyGraded: boolean;
    sumGradedScores: number;
    gradedCount: number;
    totalMaxPoints: number;
    gradedMaxPoints: number;
    gradeDetail: GradeDetail | null;
    /** Steps to the previous or next stamp target (issue #330). */
    onStep: (dir: 1 | -1) => void;
    /** Exercises the stepper stops at (`stepTargets`). */
    stepFilter?: TargetFilter;
    atFirstStudent: boolean;
    /** An exercise pass (issue #236): no totals, grade or closing remark, only the pass's exercise. */
    focus?: boolean;
    onFlush: () => Promise<void>;
    /** The closing remark's edits (`ScanCanvasViewer.setRemark`/`confirmRemark`). */
    onRemark: (text: string) => void;
    onConfirmRemark: () => void;
    /** Whether only the summary and the current target show; bindable so the scan can use the room. */
    collapsed?: boolean;
    /** From `md`: a slim strip atop the sample-solution column (issue #237), folded to one row; opening it there never touches the stored preference. */
    strip?: boolean;
    class?: string;
  }

  let { examId, exercises, currentSub, isFullyGraded, sumGradedScores, gradedCount, totalMaxPoints, gradedMaxPoints, gradeDetail, onStep, stepFilter, atFirstStudent, focus = false, onFlush, onRemark, onConfirmRemark, collapsed = $bindable(false), strip = false, class: className = "" }: Props = $props();

  const KEY = "grading_score_card_collapsed";
  const wide = minWidth("md");
  // Remembered per browser; without a choice the card starts open beside the scan and closed as a phone sheet.
  let stored = $state(safeLocalStorage.getItem(KEY));
  let stripped = $derived(strip && $wide);
  let stripOpen = $state(false);
  let oneRow = $derived(stripped && collapsed);

  function toggle() {
    if (stripped) {
      stripOpen = !stripOpen;
      return;
    }
    stored = collapsed ? "0" : "1";
    safeLocalStorage.setItem(KEY, stored);
  }

  $effect.pre(() => {
    const folded = stored === null ? !$wide : stored === "1";
    const next = stripped ? !stripOpen : folded;
    untrack(() => (collapsed = next));
  });

  // Each time the solution opens, the strip starts folded again.
  $effect.pre(() => {
    if (!stripped) untrack(() => (stripOpen = false));
  });
</script>

<section
  class="z-30 flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden bg-surface-raised
    {stripped ? 'w-full' : 'rounded-float border border-line md:w-52 md:self-start md:shadow-md'} {collapsed ? '' : 'h-[70dvh] md:h-auto md:max-h-full'} {className}"
  aria-label={$t("grading.workspace.scorePanel")}
>
  <!-- Folded in the solution strip, summary and the target's field share one row (issue #237). -->
  <div class={oneRow ? "flex shrink-0 items-center gap-2 border-b border-line pr-1" : "contents"}>
  <div class="shrink-0 py-1.5 pr-1 pl-2 {oneRow ? 'min-w-0 flex-1' : 'border-b border-line'}">
    <GradeSummaryCard {isFullyGraded} {sumGradedScores} {gradedCount} exercisesLength={exercises.length} {totalMaxPoints} {gradedMaxPoints} {gradeDetail} title={focus ? $t("grading.pass.cardTitle") : undefined}>
      {#snippet end()}
        <!-- Points down while folded ("open"), up while open ("fold"). -->
        <Button
          size="sm"
          variant="text"
          severity="secondary"
          iconOnly
          icon={collapsed ? faChevronDown : faChevronUp}
          aria-expanded={!collapsed}
          onClick={toggle}
          title={collapsed ? $t("grading.workspace.expandScores") : $t("grading.workspace.collapseScores")}
          ariaLabel={$t("grading.workspace.scorePanel")}
        />
      {/snippet}
    </GradeSummaryCard>
  </div>
  {#if oneRow}
    <div class="w-64 max-w-[55%] shrink-0">
      <ExerciseStepper {exercises} {onStep} {stepFilter} {atFirstStudent} withInput chevrons />
    </div>
  {/if}
  </div>

  {#if !collapsed}
    <ScoreEntry {examId} submissionId={currentSub?.id} {exercises} {onStep} />
    {#if !focus}
      <div class="shrink-0 border-t border-line">
        <ClosingRemarkField onSet={onRemark} onConfirm={onConfirmRemark} />
      </div>
    {/if}
  {/if}

  <div class="flex shrink-0 flex-col gap-1.5 px-1 {oneRow ? 'empty:hidden' : 'py-1'} {collapsed ? '' : 'border-t border-line'}">
    <!-- A pass has no stepping between targets: open, the score list is enough; folded, the target's field stays. -->
    {#if (!focus || collapsed) && !oneRow}
      <ExerciseStepper {exercises} {onStep} {stepFilter} {atFirstStudent} withInput={collapsed} chevrons={!focus} />
    {/if}
    <ReviewReplyBar {examId} sub={currentSub} {exercises} {onFlush} held={focus} />
  </div>
</section>
