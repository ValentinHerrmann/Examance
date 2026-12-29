<script lang="ts">
  import { faCheck } from "@fortawesome/free-solid-svg-icons";
  import type { StepStatus } from "#lib/exam/examProgress";
  import { Badge, Icon } from "#lib/components/ui";
  import { t, type TranslationKey } from "#lib/i18n";
  import type { ExamStep } from "#lib/exam/steps";

  /** A step's status in the exam sidebar, drawer and exam-list cards: an attention count, a count (or x/y), a check when done without a count, or a yellow check while everything is made but not ticked yet. */
  interface Props {
    status: StepStatus | undefined;
    /** Names what the number counts (hover title); without it the badge has no title. */
    step?: ExamStep;
  }

  let { status, step }: Props = $props();

  const badgeKeys: Partial<Record<ExamStep, TranslationKey>> = {
    content: "exam.sidebar.badge.content",
    students: "exam.sidebar.badge.students",
    print: "exam.sidebar.badge.print",
    scan: "exam.sidebar.badge.scan",
    grade: "exam.sidebar.badge.grade",
    review: "exam.sidebar.badge.review",
  };
  let title = $derived.by(() => {
    if (status?.ready) return $t("exam.sidebar.badge.ready");
    const key = step && badgeKeys[step];
    if (key && status?.count !== undefined) return $t(key, { count: status.count, total: status.total ?? 0 });
    return status?.done ? $t("exam.sidebar.badge.done") : undefined;
  });
</script>

{#if status}
  {#if status.objections}
    <Badge size="xs" severity="warning" title={$t("review.students.navBadge", { count: status.objections })}>{status.objections}</Badge>
  {/if}
  {#if status.alert}
    <Badge size="xs" severity="danger" title={$t("sharing.delivery.badge", { count: status.alert })}>{status.alert}</Badge>
  {:else if status.ready}
    <!-- The full warning fill: its text keeps the contrast on the highlighted row in both themes. -->
    <Badge size="xs" class="bg-warning! text-warning-contrast!" {title}>
      <Icon icon={faCheck} />{#if status.count}<span class="ms-1">{status.count}/{status.total}</span>{/if}
    </Badge>
    <span class="sr-only">{title}</span>
  {:else if status.count !== undefined && status.total !== undefined}
    <Badge size="xs" severity={status.done ? "success" : "secondary"} {title}>{status.count}/{status.total}</Badge>
  {:else if status.count !== undefined && status.count > 0}
    <Badge size="xs" severity={status.done ? "success" : "secondary"} {title}>{status.count}</Badge>
  {:else if status.done}
    <span {title}><Icon icon={faCheck} class="text-xs text-success-fg" /></span>
    <span class="sr-only">{$t("exam.flow.done")}</span>
  {/if}
{/if}
