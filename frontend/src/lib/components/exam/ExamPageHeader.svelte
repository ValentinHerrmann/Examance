<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { examNavContext } from "#lib/stores/shell";
  import { EXAM_STEPS, examStepHref, type ExamStep } from "#lib/exam/steps";
  import { filledButton, nextStep } from "#lib/exam/examProgress";
  import { Button, PageHeader, actionIcons } from "#lib/components/ui";
  import type { HelpTopicId } from "#lib/help/topics";

  /** The one header row of an exam step page (issue #212): exam name, step title, the page's actions and "Next: <step>" on the right. */
  interface Props {
    examId: string;
    step: ExamStep;
    title: string;
    /** Shown behind an info icon, not as an extra line. */
    hint?: string;
    helpTopic?: HelpTopicId;
    /** False hides the Next button (the Overview has its own Continue). */
    next?: boolean;
    /** Whether the page's own task is still open (or loading), so its button leads and "Next" is outlined; without it the sidebar's status decides. */
    taskOpen?: boolean;
    actions?: Snippet;
  }

  let { examId, step, title, hint, helpTopic, next = true, taskOpen, actions: actions_ }: Props = $props();

  let nav = $derived($examNavContext?.examId === examId ? $examNavContext : null);
  let digitalGrading = $derived(nav?.exam?.digitalGrading);
  let examTitle = $derived(nav ? nav.exam?.title || $t("exam.nav.examFallback") : undefined);
  let nextFilled = $derived(taskOpen === undefined ? filledButton(step, { loaded: nav?.loaded ?? false, status: nav?.progress[step], digitalGrading }) === "next" : !taskOpen);
  let nextOf = $derived(next ? nextStep(step, digitalGrading, $moduleOn) : null);
  let nextLabel = $derived(EXAM_STEPS.find((s) => s.step === nextOf)?.labelKey);
</script>

<PageHeader {title} {hint} {helpTopic} context={examTitle}>
  {#snippet actions()}
    {@render actions_?.()}
    {#if nextOf && nextLabel}
      <Button variant={nextFilled ? "solid" : "outlined"} href={examStepHref(examId, nextOf)} iconRight={actionIcons.next}>{$t("exam.flow.next", { step: $t(nextLabel) })}</Button>
    {/if}
  {/snippet}
</PageHeader>
