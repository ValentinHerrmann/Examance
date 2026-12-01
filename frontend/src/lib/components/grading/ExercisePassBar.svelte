<script lang="ts">
  // Leaf: subscribes to gradingStore directly (scoped exception, see #lib/grading/gradingStore.ts). The bar of an exercise pass (issue #236): which exercise, how far, whole or part by part, and the AI suggestion of the shown student with "Confirm & next" (each one confirmed on its own, issue #368).
  import { gradingStore } from "#lib/grading/gradingStore";
  import { isAgentSuggestion } from "#lib/grading/agentSuggestions";
  import type { ExerciseRecord } from "#lib/db/schema";
  import type { PassKind, PassUnit } from "#lib/grading/exercisePass";
  import { exerciseParts, REST_KEY } from "#lib/grading/partScores";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { t } from "#lib/i18n";
  import { exercisePassHref } from "#lib/utils/links";
  import { faCheck, faComments, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Button, Icon, actionIcons } from "#lib/components/ui";

  interface Props {
    examId: string;
    exercise: ExerciseRecord;
    unit: PassUnit;
    kind: PassKind;
    /** Student position within the pass, 1-based. */
    position: number;
    total: number;
    onConfirmNext: () => void;
  }

  let { examId, exercise, unit, kind, position, total, onConfirmNext }: Props = $props();

  let hasParts = $derived(exerciseParts(exercise).length > 0);
  let byPart = $derived(unit.partKey !== null);
  let title = $derived(exercise.title || exercise.name || "");
  let partTag = $derived.by(() => {
    if (unit.partKey === null) return "";
    return unit.partKey === REST_KEY ? $t("grading.stepper.rest") : `${unit.partKey})`;
  });
  let meta = $derived($gradingStore.mcState[exercise.id]?.omrMeta);
  let suggestion = $derived(isAgentSuggestion(meta) ? meta : undefined);
  let confirmed = $derived(!!suggestion?.reviewedAt);
  // The store refuses a confirmation while the scan loads (its marks are not there yet).
  let loadingScan = $derived($gradingStore.strokesSubmissionId === null);
  let confirming = $derived(Boolean(suggestion) && !confirmed);
  let nextTitle = $derived.by(() => {
    if (loadingScan) return $t("scanning.check.ai.waitForScan");
    return confirming ? $t("scanning.check.ai.confirmNextHint") : undefined;
  });
</script>

<!-- One slim row: the exercise and the position, the parts switch, the AI suggestion, and the one action that moves the pass on. -->
<div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface-raised px-2 py-1.5 text-sm">
  <span class="min-w-0 truncate font-semibold text-content" title={title}>
    {$t("grading.pass.exercise", { tag: exerciseTag(exercise) })}{partTag ? `\u00a0${partTag}` : ""}{title ? ` · ${title}` : ""}
  </span>
  {#if kind === "objections"}
    <Badge severity="warning" size="xs"><Icon icon={faComments} class="mr-1" />{$t("grading.pass.objectionsBadge")}</Badge>
  {/if}
  <span class="text-xs text-muted">{$t("grading.pass.position", { current: position, total })}</span>
  {#if hasParts}
    <div class="flex items-center gap-1" role="group" aria-label={$t("grading.pass.partsLabel")}>
      <Button size="sm" variant="outlined" severity="secondary" href={exercisePassHref(examId, exercise.id, { objections: kind === "objections" })} pressed={!byPart}>{$t("grading.pass.whole")}</Button>
      <Button size="sm" variant="outlined" severity="secondary" href={exercisePassHref(examId, exercise.id, { byPart: true, objections: kind === "objections" })} pressed={byPart}>{$t("grading.pass.byPart")}</Button>
    </div>
  {/if}
  <div class="flex min-w-0 flex-1 items-center gap-2">
    {#if suggestion}
      <Icon icon={faRobot} class="shrink-0 text-muted" />
      <span class="min-w-0 truncate" title={suggestion.agentNote}>
        {suggestion.agentNote ? $t("grading.agent.note", { note: suggestion.agentNote }) : $t("scanning.check.ai.noNote")}
      </span>
      {#if confirmed}
        <span class="inline-flex shrink-0 items-center gap-1 text-xs text-success-fg"><Icon icon={faCheck} />{$t("grading.agent.confirmed")}</span>
      {/if}
    {/if}
  </div>
  <Button size="sm" icon={confirming ? faCheck : actionIcons.next} onClick={onConfirmNext} disabled={loadingScan} title={nextTitle}>
    {confirming ? $t("scanning.check.ai.confirmNext") : $t("scanning.check.ai.next")}
  </Button>
</div>
