<script lang="ts">
  import type { ExerciseRecord } from "#lib/db/schema";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { activeTarget, gradingTargets, keepTargets, skipMc, stepActive, targetTag, type GradingTarget, type TargetFilter } from "#lib/grading/gradingTargets";
  import { agentRowOf, resetExercise, resetPart, scoresLoaded, setPart, setTotal } from "#lib/grading/scoreEdits";
  import { exerciseParts, partOverrideKey } from "#lib/grading/partScores";
  import { isMcQuestion } from "#lib/grading/mcScore";
  import { mcCheckOwnsScore } from "#lib/grading/mcBoxOptions";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
  import { Button } from "#lib/components/ui";
  import ScoreRow from "./ScoreRow.svelte";

  /** Previous/next stamp target of the score card (issue #330): chevrons, unlike the header's outlined student arrows and the card's fold chevron at the top. */
  interface Props {
    exercises: ExerciseRecord[];
    onStep: (dir: 1 | -1) => void;
    /** Exercises it stops at (`stepTargets`, MC skipped by default). */
    stepFilter?: TargetFilter;
    /** Shows the target's score field (the collapsed card); otherwise only its name, the field is in the list. */
    withInput?: boolean;
    /** The first student: stepping back from the first target goes nowhere. */
    atFirstStudent?: boolean;
    /** Off in the score card of an exercise pass (issue #236), where the list picks a part; the pass header turns them on only with more than one target. */
    chevrons?: boolean;
    /** The pass header's field (issue #237): it stands in for the score list, so it carries the AI badge, the objection badge and the exercise total. */
    details?: boolean;
  }

  let { exercises, onStep, stepFilter, withInput = false, atFirstStudent = false, chevrons = true, details = false }: Props = $props();

  let all = $derived(gradingTargets(exercises));
  let kept = $derived(keepTargets(all, stepFilter ?? skipMc));
  // The active target even when the stepper skips it (a clicked MC row), so its name still shows.
  let target: GradingTarget | undefined = $derived(activeTarget(all, $gradingStore.activeExerciseId, $gradingStore.activePartLabel));
  let atStart = $derived(stepActive(all, kept, $gradingStore.activeExerciseId, $gradingStore.activePartLabel, -1).kind === "before");

  function value(tg: GradingTarget): number | null | undefined {
    return tg.partKey === null ? $gradingStore.scoreInputs[tg.exercise.id] : $gradingStore.partInputs[tg.exercise.id]?.[tg.partKey];
  }

  function manual(tg: GradingTarget): boolean {
    return !!$gradingStore.manualOverride[tg.partKey === null ? tg.exercise.id : partOverrideKey(tg.exercise.id, tg.partKey)];
  }

  function onValue(tg: GradingTarget, v: number | null) {
    if (tg.partKey === null) setTotal(tg.exercise, v);
    else setPart(tg.exercise, tg.partKey, v);
  }

  function onReset(tg: GradingTarget) {
    if (tg.partKey === null) resetExercise(tg.exercise);
    else resetPart(tg.exercise, tg.partKey);
  }
  /** An MC score with a usable scan reading is changed only in the MC check (issue #367). */
  const mcLocked = (tg: GradingTarget) => isMcQuestion(tg.exercise) && mcCheckOwnsScore(tg.exercise, $gradingStore.mcState[tg.exercise.id]?.omrMeta);
  // Reads $t, so the label follows a language switch.
  const tag = (target: GradingTarget) => targetTag(target, $t("grading.stepper.rest"));
</script>

<div class="flex min-w-0 items-center gap-0.5" role="group" aria-label={$t("grading.stepper.label")}>
  {#if chevrons}<Button
    size="sm"
    variant="text"
    severity="secondary"
    iconOnly
    icon={faChevronLeft}
    disabled={atFirstStudent && atStart}
    onClick={() => onStep(-1)}
    title={$t("grading.stepper.prev")}
    ariaLabel={$t("grading.stepper.prev")}
  />{/if}
  <div class="min-w-0 flex-1">
    {#if target && withInput}
      <ScoreRow
        loading={!scoresLoaded($gradingStore)}
        value={value(target)}
        max={target.max}
        active={false}
        manual={manual(target)}
        readonlyReason={mcLocked(target) ? $t("grading.scoreEntry.mcReadonly") : undefined}
        resettable={!mcLocked(target)}
        inputId="score-stepper"
        compact
        reviewKey={details ? target.exercise.id : undefined}
        agent={details ? agentRowOf(target.exercise, $gradingStore, target.partKey) : undefined}
        ariaLabel={tag(target)}
        onEnter={() => onStep(1)}
        onSelect={() => {}}
        onValue={(v) => onValue(target!, v)}
        onReset={() => onReset(target!)}
      >
        {#snippet label()}
          <span class="text-sm font-bold text-content">{tag(target!)}</span>
          {#if details && target!.partKey !== null && exerciseParts(target!.exercise).length > 0}
            {@const sum = $gradingStore.scoreInputs[target!.exercise.id]}
            <span class="shrink-0 text-xs text-muted tabular-nums" title={$t("grading.stepper.exerciseTotal")}>Σ {sum == null ? "–" : $fmt.number(sum)}/{$fmt.number(target!.exercise.maxPoints)}</span>
          {/if}
        {/snippet}
      </ScoreRow>
    {:else if target}
      <span class="block truncate text-center text-sm font-bold text-content" title={$t("grading.scoreEntry.stampTarget")}>{tag(target)}</span>
    {/if}
  </div>
  {#if chevrons}<Button
    size="sm"
    variant="text"
    severity="secondary"
    iconOnly
    icon={faChevronRight}
    onClick={() => onStep(1)}
    title={$t("grading.stepper.next")}
    ariaLabel={$t("grading.stepper.next")}
  />{/if}
</div>
