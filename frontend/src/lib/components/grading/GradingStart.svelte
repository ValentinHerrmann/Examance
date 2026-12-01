<script lang="ts">
  // The "By exercise" tab of Digital grading (issue #236, docs/dev/grading_by_exercise.md): every exercise's progress with its pass (the route tabs are the step's only navigation); publishing and objections live in the Review step, shared with paper grading.
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faPenToSquare, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { passProgress, type ExerciseProgress } from "#lib/grading/exercisePass";
  import { loadPassData, type PassData } from "#lib/grading/exercisePassLoad";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { exercisePassHref } from "#lib/utils/links";
  import { t } from "#lib/i18n";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import ReviewProgress, { type ProgressRow } from "#lib/components/verify/ReviewProgress.svelte";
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

  let byId = $derived(new Map((data?.exercises ?? []).map((ex) => [ex.id, ex])));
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
  <ExamPageHeader {examId} step="grade" title={$t("grading.start.title")} hint={$t("grading.start.hint")} helpTopic="grading" />

  {#if errorMsg}
    <Alert severity="danger" class="mb-6">{$t("grading.start.loadFailed", { message: errorMsg })}</Alert>
  {:else if !data}
    <div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("grading.pass.loading")}</div>
  {:else if data.submissions.length === 0}
    <EmptyState level="h2" title={$t("grading.page.empty")} class="py-16" />
  {:else}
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
