<script lang="ts">
  // Leaf: subscribes to gradingStore directly (scoped exception, see #lib/grading/gradingStore.ts); shows the active exercise's AI suggestion above the grading workspace of the AI review (issue #368).
  import { gradingStore } from "#lib/grading/gradingStore";
  import { isAgentSuggestion } from "#lib/grading/agentSuggestions";
  import { isMcQuestion } from "#lib/grading/mcScore";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { t } from "#lib/i18n";
  import { aiCheckHref } from "#lib/utils/links";
  import { faArrowLeft, faCheck, faRobot, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Button, Icon, actionIcons } from "#lib/components/ui";

  interface Props {
    examId: string;
    /** The shown student's exercises, to name the active one and spot an MC question. */
    exercises: ExerciseRecord[];
    /** Student position within the review, 1-based. */
    position: number;
    total: number;
    onConfirmNext: () => void;
  }

  let { examId, exercises, position, total, onConfirmNext }: Props = $props();

  let exercise = $derived(exercises.find((e) => e.id === $gradingStore.activeExerciseId));
  let meta = $derived(exercise ? $gradingStore.mcState[exercise.id]?.omrMeta : undefined);
  let suggestion = $derived(isAgentSuggestion(meta) ? meta : undefined);
  let confirmed = $derived(!!suggestion?.reviewedAt);
  // The store refuses a confirmation while the scan loads (its marks are not there yet).
  let loadingScan = $derived($gradingStore.strokesSubmissionId === null);
</script>

<!-- One slim row: back, what the agent suggested for the active exercise, and the one action that moves the review on. -->
<div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface-raised px-2 py-1.5 text-sm">
  <Button variant="text" severity="secondary" size="sm" icon={faArrowLeft} href={aiCheckHref(examId)}>{$t("scanning.check.ai.backToList")}</Button>
  <span class="text-xs text-muted">{$t("scanning.check.ai.studentOf", { current: position, total })}</span>
  <div class="flex min-w-0 flex-1 items-center gap-2">
    <Icon icon={faRobot} class="shrink-0 text-muted" />
    {#if suggestion}
      <span class="min-w-0 truncate" title={suggestion.agentNote}>
        {suggestion.agentNote ? $t("grading.agent.note", { note: suggestion.agentNote }) : $t("scanning.check.ai.noNote")}
      </span>
      {#if confirmed}
        <span class="inline-flex shrink-0 items-center gap-1 text-xs text-success-fg"><Icon icon={faCheck} />{$t("grading.agent.confirmed")}</span>
      {/if}
      {#if exercise && isMcQuestion(exercise)}
        <span class="inline-flex shrink-0 items-center gap-1 text-xs text-warning-fg"><Icon icon={faTriangleExclamation} />{$t("scanning.verify.agentQueue.onMc")}</span>
      {/if}
    {:else}
      <span class="min-w-0 truncate text-muted">{$t("scanning.check.ai.noSuggestionHere")}</span>
    {/if}
  </div>
  <Button size="sm" icon={suggestion && !confirmed ? faCheck : actionIcons.next} onClick={onConfirmNext} disabled={loadingScan} title={loadingScan ? $t("scanning.check.ai.waitForScan") : $t("scanning.check.ai.confirmNextHint")}>
    {suggestion && !confirmed ? $t("scanning.check.ai.confirmNext") : $t("scanning.check.ai.next")}
  </Button>
</div>
