<script lang="ts">
  // Leaf: subscribes to gradingStore directly (scoped exception, see #lib/grading/gradingStore.ts). A pass's part of the grading header row (issue #236): which exercise, the parts switch and the shown student's AI suggestion; the main button is `PassNextButton`.
  import { goto } from "$app/navigation";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { isAgentSuggestion } from "#lib/grading/agentSuggestions";
  import type { ExerciseRecord } from "#lib/db/schema";
  import type { PassKind, PassUnit } from "#lib/grading/exercisePass";
  import { exerciseParts, REST_KEY } from "#lib/grading/partScores";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { t } from "#lib/i18n";
  import { exercisePassHref } from "#lib/utils/links";
  import { faCheck, faComments, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Icon, Switch } from "#lib/components/ui";

  interface Props {
    examId: string;
    exercise: ExerciseRecord;
    unit: PassUnit;
    kind: PassKind;
  }

  let { examId, exercise, unit, kind }: Props = $props();

  let hasParts = $derived(exerciseParts(exercise).length > 0);
  let title = $derived(exercise.title || exercise.name || "");
  let partTag = $derived.by(() => {
    if (unit.partKey === null) return "";
    return unit.partKey === REST_KEY ? $t("grading.stepper.rest") : `${unit.partKey})`;
  });
  let meta = $derived($gradingStore.mcState[exercise.id]?.omrMeta);
  let suggestion = $derived(isAgentSuggestion(meta) ? meta : undefined);

  /** The other mode is another pass (its own order), so the switch opens its address. */
  function setByPart(on: boolean) {
    void goto(exercisePassHref(examId, exercise.id, { whole: !on, objections: kind === "objections" }));
  }
</script>

<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
  <span class="min-w-0 truncate font-semibold text-content" title={title}>
    {$t("grading.pass.exercise", { tag: exerciseTag(exercise) })}{partTag ? `\u00a0${partTag}` : ""}{title ? ` · ${title}` : ""}
  </span>
  {#if kind === "objections"}
    <Badge severity="warning" size="xs"><Icon icon={faComments} class="mr-1" />{$t("grading.pass.objectionsBadge")}</Badge>
  {/if}
  {#if hasParts}
    <Switch class="text-xs" checked={unit.partKey !== null} label={$t("grading.pass.partsSwitch")} onChange={setByPart} />
  {/if}
  {#if suggestion}
    <span class="flex min-w-0 items-center gap-1.5" title={suggestion.agentNote}>
      <Icon icon={faRobot} class="shrink-0 text-muted" />
      <span class="min-w-0 truncate">{suggestion.agentNote ? $t("grading.agent.note", { note: suggestion.agentNote }) : $t("scanning.check.ai.noNote")}</span>
      {#if suggestion.reviewedAt}
        <span class="inline-flex shrink-0 items-center gap-1 text-xs text-success-fg"><Icon icon={faCheck} />{$t("grading.agent.confirmed")}</span>
      {/if}
    </span>
  {/if}
</div>
