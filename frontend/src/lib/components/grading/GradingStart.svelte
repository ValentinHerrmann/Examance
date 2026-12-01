<script lang="ts">
  // The "By exercise" tab of Digital grading (issue #236, docs/dev/grading_by_exercise.md): the digital grading steps with their status, and every exercise's progress with its pass; publishing and objections live in the Review step, shared with paper grading.
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faPenToSquare, faRobot, faUserCheck } from "@fortawesome/free-solid-svg-icons";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { summarizeMcCheck } from "#lib/grading/mcVerification";
  import { useCheckStats } from "#lib/grading/checkStats.svelte";
  import { passProgress, type ExerciseProgress } from "#lib/grading/exercisePass";
  import { loadPassData, type PassData } from "#lib/grading/exercisePassLoad";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { exercisePassHref, gradeHref, mcCheckHref } from "#lib/utils/links";
  import { t } from "#lib/i18n";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import ReviewProgress, { type ProgressRow } from "#lib/components/verify/ReviewProgress.svelte";
  import GradingWorkflow, { type WorkflowStep } from "./GradingWorkflow.svelte";
  import { Alert, Badge, Button, EmptyState, Icon, PageShell, Spinner } from "#lib/components/ui";

  interface Props {
    examId: string;
  }

  let { examId }: Props = $props();

  // Raw: loaded records, read only.
  let data = $state.raw<PassData | null>(null);
  let progress = $state.raw<ExerciseProgress[]>([]);
  let errorMsg = $state("");

  onMount(async () => {
    await awaitSessionReady();
    if (!get(isUnlocked)) {
      await goto("/unlock");
      return;
    }
    try {
      const d = await loadPassData(examId, get(sessionStore).sessionKey, false);
      data = d;
      progress = passProgress(examId, d.exercises, d.studentsOf, []);
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    }
  });

  // Open MC items from the step's shared check load (issue #368); the graded count from the loaded submissions.
  const check = useCheckStats();
  let mc = $derived(check.stats ? summarizeMcCheck(check.stats.items, check.stats.agentItems) : null);
  let graded = $derived(data ? { count: data.submissions.filter((s) => typeof s.totalScore === "number" && !Number.isNaN(s.totalScore)).length, total: data.submissions.length } : null);
  let byId = $derived(new Map((data?.exercises ?? []).map((ex) => [ex.id, ex])));
  let aiOpen = $derived(progress.reduce((s, p) => s + p.aiOpen, 0));
  let ungraded = $derived(progress.reduce((s, p) => s + p.open - p.aiOpen, 0));
  let firstAi = $derived(progress.find((p) => p.aiOpen > 0));
  let firstOpen = $derived(progress.find((p) => p.open > 0));

  /** A failed or pending read shows no count, never a 0 (issue #212). */
  let steps = $derived<WorkflowStep[]>([
    { key: "mc", label: $t("grading.start.stepMc"), href: mcCheckHref(examId), done: mc ? mc.open - mc.agentOpen === 0 : undefined, status: mc && mc.open - mc.agentOpen > 0 ? $t("grading.start.open", { count: mc.open - mc.agentOpen }) : undefined },
    { key: "ai", label: $t("grading.start.stepAi"), href: firstAi ? exercisePassHref(examId, firstAi.exerciseId) : undefined, done: data ? aiOpen === 0 : undefined, status: data && aiOpen > 0 ? $t("grading.start.open", { count: aiOpen }) : undefined },
    { key: "grade", label: $t("grading.start.stepGrade"), href: firstOpen ? exercisePassHref(examId, firstOpen.exerciseId) : undefined, done: data ? ungraded === 0 : undefined, status: data && ungraded > 0 ? $t("grading.start.open", { count: ungraded }) : undefined },
    { key: "full", label: $t("grading.start.stepFull"), href: gradeHref(examId, { view: "full" }), done: graded ? graded.count >= graded.total && graded.total > 0 : undefined, status: graded ? $t("grading.start.graded", { count: graded.count, total: graded.total }) : undefined },
  ]);

  let rows = $derived<ProgressRow[]>(
    progress.map((p) => {
      const ex = byId.get(p.exerciseId);
      const title = ex?.title || ex?.name || "";
      const tag = ex ? exerciseTag(ex) : "";
      return { key: p.exerciseId, label: title ? `${tag} · ${title}` : tag, reviewed: p.total - p.open, total: p.total, tone: p.aiOpen > 0 ? "unsure" : "sure" };
    }),
  );
  let progressById = $derived(new Map(progress.map((p) => [p.exerciseId, p])));
  let gradedAll = $derived(progress.reduce((s, p) => s + p.total - p.open, 0));
  let totalAll = $derived(progress.reduce((s, p) => s + p.total, 0));
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="grade" title={$t("grading.start.title")} hint={$t("grading.start.hint")} helpTopic="grading">
    {#snippet actions()}
      <Button variant="outlined" severity="secondary" size="sm" icon={faUserCheck} href={gradeHref(examId, { view: "full" })}>{$t("grading.start.fullReview")}</Button>
    {/snippet}
  </ExamPageHeader>

  {#if errorMsg}
    <Alert severity="danger" class="mb-6">{$t("grading.start.loadFailed", { message: errorMsg })}</Alert>
  {:else if !data}
    <div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("grading.pass.loading")}</div>
  {:else if data.submissions.length === 0}
    <EmptyState level="h2" title={$t("grading.page.empty")} class="py-16" />
  {:else}
    <GradingWorkflow {steps} class="mb-6" />
    <ReviewProgress heading={$t("grading.start.byExercise")} overall={$t("grading.start.graded", { count: gradedAll, total: totalAll })} {rows} graded>
      {#snippet rowExtra(row)}
        {@const p = progressById.get(row.key)}
        {#if p}
          <div class="mt-2 flex flex-wrap items-center gap-2">
            {#if p.aiOpen > 0}<Badge severity="warning" size="xs"><Icon icon={faRobot} class="mr-1" />{$t("grading.start.aiOpen", { count: p.aiOpen })}</Badge>{/if}
            {#if p.open > 0}
              <Button size="sm" icon={faPenToSquare} href={exercisePassHref(examId, p.exerciseId)}>{$t("grading.start.grade")}</Button>
            {/if}
          </div>
        {/if}
      {/snippet}
    </ReviewProgress>
    {#if progress.length === 0}
      <p class="mt-4 text-sm text-muted">{$t("grading.start.onlyMc")}</p>
    {/if}
  {/if}
</PageShell>
