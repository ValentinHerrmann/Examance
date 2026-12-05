<script lang="ts">
  // A pass's part of the grading header row (issue #236): which exercise and the parts switch; the main button is `PassNextButton`, the AI reason `PassAgentNote`.
  import { goto } from "$app/navigation";
  import type { ExerciseRecord } from "#lib/db/schema";
  import type { PassKind, PassUnit } from "#lib/grading/exercisePass";
  import { exerciseParts, REST_KEY } from "#lib/grading/partScores";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { t } from "#lib/i18n";
  import { exercisePassHref } from "#lib/utils/links";
  import { faComments } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Icon, Switch } from "#lib/components/ui";
  import GradingViewSwitches from "./GradingViewSwitches.svelte";

  interface Props {
    examId: string;
    exercise: ExerciseRecord;
    unit: PassUnit;
    kind: PassKind;
    /** The pass started at the first open student: the other mode does too. */
    ungraded: boolean;
  }

  let { examId, exercise, unit, kind, ungraded }: Props = $props();

  let hasParts = $derived(exerciseParts(exercise).length > 0);
  let title = $derived(exercise.title || exercise.name || "");
  let partTag = $derived.by(() => {
    if (unit.partKey === null) return "";
    return unit.partKey === REST_KEY ? $t("grading.stepper.rest") : `${unit.partKey})`;
  });

  /** The other mode is another pass (its own order), so the switch opens its address. */
  function setByPart(on: boolean) {
    void goto(exercisePassHref(examId, exercise.id, { whole: !on, objections: kind === "objections", ungraded }));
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
  <GradingViewSwitches pass />
</div>
