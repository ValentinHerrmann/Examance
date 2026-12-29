<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  import { faPlus } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Card, Spinner, actionIcons } from "#lib/components/ui";
  import { EXAM_STEPS, examStepHref } from "#lib/exam/steps";
  import type { ExamRecord } from "#lib/db/schema";
  import { continueStep, examProgress } from "#lib/exam/examProgress";
  import { examCourse, titleStates } from "#lib/utils/examLabel";
  import type { ExamStats } from "#lib/utils/examStats";
  import { examHref } from "#lib/utils/links";
  import HomeSection from "./HomeSection.svelte";

  /** The home page's newest exams (issue #375): each with the step it continues at, as in the exam list. */
  interface Props {
    exams: readonly ExamRecord[];
    total: number;
    /** Null when the read failed: the step is then judged without it. */
    stats: ReadonlyMap<string, ExamStats> | null;
    studentCounts: ReadonlyMap<string, number> | null;
    /** The exam list has not arrived yet. */
    loading?: boolean;
    /** The counts behind each exam's next step are still loading: a spinner stands in for the button. */
    countsLoading?: boolean;
  }

  let { exams, total, stats, studentCounts, loading = false, countsLoading = false }: Props = $props();

  function next(exam: ExamRecord) {
    const s = stats?.get(exam.id);
    const step = continueStep(
      examProgress({
        studentCount: studentCounts ? (studentCounts.get(exam.id) ?? 0) : undefined,
        submissionCount: stats ? (s?.submissionCount ?? 0) : undefined,
        gradedCount: stats ? (s?.count ?? 0) : undefined,
      }),
      exam.digitalGrading,
      $moduleOn,
    );
    return { href: examStepHref(exam.id, step), label: EXAM_STEPS.find((x) => x.step === step)?.labelKey };
  }
</script>

<HomeSection title={$t("home.exams.title")}>
  {#snippet actions()}
    {#if total > 0}<Button href="/exams" size="sm" variant="text">{$t("home.exams.all")}</Button>{/if}
    <Button href="/exam/new" size="sm" variant="outlined" icon={faPlus}>{$t("home.exams.create")}</Button>
  {/snippet}
  {#if loading}
    <Card class="flex items-center gap-3 text-sm text-muted"><Spinner />{$t("home.exams.loading")}</Card>
  {:else if exams.length === 0}
    <p class="m-0 text-sm text-muted">{$t("home.exams.empty")}</p>
  {:else}
    <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      {#each exams as exam (exam.id)}
        {@const step = next(exam)}
        {@const details = [exam.fach, examCourse(exam), exam.testart].filter((v) => v && !titleStates(exam, v)).join(" · ")}
        <Card class="flex min-w-0 flex-col gap-2">
          <a href={examHref(exam.id)} class="min-w-0 no-underline">
            <span class="block truncate font-semibold text-content">{exam.title || $t("dashboard.examList.untitledExam")}</span>
            {#if details}<span class="block truncate text-sm text-muted">{details}</span>{/if}
          </a>
          {#if countsLoading}
            <Spinner class="mt-auto min-h-8 self-start text-muted" />
          {:else if step.label}
            <Button href={step.href} size="sm" iconRight={actionIcons.next} class="mt-auto self-start">{$t("exam.flow.continue", { step: $t(step.label) })}</Button>
          {/if}
        </Card>
      {/each}
    </div>
  {/if}
</HomeSection>
