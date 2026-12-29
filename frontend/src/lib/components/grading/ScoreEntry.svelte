<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { t } from "#lib/i18n";
  import ScoreRow from "./ScoreRow.svelte";
  import { exerciseParts, hasPartValues, partOverrideKey, REST_KEY, restMax } from "#lib/grading/partScores";
  import { agentRowOf, exerciseTag, resetExercise, resetPart, scoresLoaded, setPart, setTotal } from "#lib/grading/scoreEdits";
  import { isMcQuestion } from "#lib/grading/mcScore";
  import { mcCheckOwnsScore } from "#lib/grading/mcBoxOptions";
  import { mcCheckHref } from "#lib/utils/links";
  import { CrossLink } from "#lib/components/ui";

  interface Props {
    examId: string;
    /** The shown student's submission: the MC rows link to its item in the MC check. */
    submissionId?: string;
    exercises: ExerciseRecord[];
    /** Enter in a score field steps to the next target. */
    onStep?: (dir: 1 | -1) => void;
  }

  let { examId, submissionId, exercises, onStep }: Props = $props();
  let onEnter = $derived(onStep ? () => onStep(1) : undefined);

  function isTarget(ex: ExerciseRecord, label: string): boolean {
    return $gradingStore.activeExerciseId === ex.id && $gradingStore.activePartLabel === label;
  }

  /** The points-outside-the-parts row: shown when the exercise has such points or stamps landed there (then only to correct them, never as the target, issue #234). */
  function showRest(ex: ExerciseRecord): boolean {
    return exerciseParts(ex).length > 0 && (restMax(ex) > 0 || $gradingStore.partInputs[ex.id]?.[REST_KEY] != null);
  }

  /** Why a total is not typed: an MC score owned by the MC check (issue #367), or a sum of parts. */
  function readonlyReason(mcLocked: boolean, hasParts: boolean): string | undefined {
    if (mcLocked) return $t("grading.scoreEntry.mcReadonly");
    return hasParts ? $t("grading.scoreEntry.sumOfParts") : undefined;
  }

  /** An exercise with parts is graded only through them (issue #330): its row selects the first part. */
  function selectExercise(ex: ExerciseRecord) {
    gradingStore.setActivePart(ex.id, exerciseParts(ex)[0]?.label ?? "");
  }
</script>

<!-- One flat list: hairlines between rows, a stronger line between exercises; no gaps or frames that cost width (issue #328). The card header carries the totals, so no title row (issue #330). -->
<div class="flex min-h-0 flex-1 flex-col divide-y divide-line-strong overflow-y-auto" role="group" aria-label={$t("grading.scoreEntry.title", { count: exercises.length })}>
  {#each exercises as ex (ex.id)}
    {@const parts = $gradingStore.partInputs[ex.id]}
    {@const hasParts = exerciseParts(ex).length > 0}
    {@const mc = isMcQuestion(ex)}
    {@const locked = mcCheckOwnsScore(ex, $gradingStore.mcState[ex.id]?.omrMeta)}
    <div class="divide-y divide-line">
    <ScoreRow
      loading={!scoresLoaded($gradingStore)}
      value={$gradingStore.scoreInputs[ex.id]}
      max={ex.maxPoints}
      active={!hasParts && isTarget(ex, "")}
      manual={!!$gradingStore.manualOverride[ex.id] && !hasPartValues(parts)}
      readonlyReason={readonlyReason(locked, hasParts)}
      resettable={!locked}
      inputId={`score-${ex.id}`}
      reviewKey={ex.id}
      agent={agentRowOf(ex, $gradingStore)}
      {onEnter}
      onSelect={() => selectExercise(ex)}
      onValue={(v) => setTotal(ex, v)}
      onReset={() => resetExercise(ex)}
    >
      {#snippet label()}
        <!-- Plain text, no link to the exercise editor: a pen or palm tapped it by accident while grading (issue #233). -->
        <span class="text-sm font-bold text-content">{exerciseTag(ex)}</span>
        <!-- MC answers are checked in their own tab, never in the narrow score card (issue #367). -->
        {#if locked && submissionId}
          <CrossLink href={mcCheckHref(examId, { submissionId, exerciseId: ex.id, queue: "all" })} title={$t("grading.scoreEntry.mcCheckHint")} class="text-xs pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">{$t("grading.scoreEntry.mcCheck")}</CrossLink>
        {:else if mc && $moduleOn("omr")}
          <!-- No reading the MC check could open: its overview, and the score is typed here. -->
          <CrossLink href={mcCheckHref(examId)} title={$t("grading.scoreEntry.mcCheckNoReading")} class="text-xs pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">{$t("grading.scoreEntry.mcCheck")}</CrossLink>
        {/if}
      {/snippet}
    </ScoreRow>
    {#each exerciseParts(ex) as part (part.label)}
      <ScoreRow
        loading={!scoresLoaded($gradingStore)}
        nested
        value={parts?.[part.label]}
        max={part.max}
        active={isTarget(ex, part.label)}
        manual={!!$gradingStore.manualOverride[partOverrideKey(ex.id, part.label)]}
        ariaLabel={$t("grading.scoreEntry.partRowLabel", { label: part.label })}
        inputId={`score-${ex.id}-${part.label}`}
        reviewKey={partOverrideKey(ex.id, part.label)}
        agent={agentRowOf(ex, $gradingStore, part.label)}
        {onEnter}
        onSelect={() => gradingStore.setActivePart(ex.id, part.label)}
        onValue={(v) => setPart(ex, part.label, v)}
        onReset={() => resetPart(ex, part.label)}
      >
        {#snippet label()}<span class="sr-only">{$t("grading.scoreEntry.partRowLabel", { label: part.label })}</span><span class="font-semibold text-content" aria-hidden="true">{part.label})</span>{/snippet}
      </ScoreRow>
    {/each}
    {#if showRest(ex)}
      {@const rest = parts?.[REST_KEY]}
      <ScoreRow
        loading={!scoresLoaded($gradingStore)}
        nested
        value={rest}
        max={ex.maxPoints}
        maxLabel={restMax(ex)}
        active={restMax(ex) > 0 && isTarget(ex, "")}
        manual={!!$gradingStore.manualOverride[partOverrideKey(ex.id, REST_KEY)]}
        warning={rest != null && rest > restMax(ex) ? $t("grading.scoreEntry.restOverMax", { max: restMax(ex) }) : undefined}
        ariaLabel={$t("grading.scoreEntry.restRowLabel")}
        inputId={`score-${ex.id}-${REST_KEY}`}
        agent={agentRowOf(ex, $gradingStore, REST_KEY)}
        {onEnter}
        onSelect={() => (restMax(ex) > 0 ? gradingStore.setActivePart(ex.id, "") : selectExercise(ex))}
        onValue={(v) => setPart(ex, REST_KEY, v)}
        onReset={() => resetPart(ex, REST_KEY)}
      >
        {#snippet label()}<span class="font-semibold text-content">{$t("grading.scoreEntry.restRowLabel")}</span>{/snippet}
      </ScoreRow>
    {/if}
    </div>
  {/each}
</div>
