<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  // The "By exercise" and (`whole`) "Whole exams" tabs of Digital grading (issue #236, docs/dev/grading_by_exercise.md): progress with the start buttons of each pass or of the full review (the route tabs are the step's only navigation); publishing and objections live in the Review step, shared with paper grading.
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faForwardFast, faPlay, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { passProgress, type ExerciseProgress } from "#lib/grading/exercisePass";
  import { loadPassData, type PassData } from "#lib/grading/exercisePassLoad";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { exercisePassHref, gradeHref } from "#lib/utils/links";
  import { t } from "#lib/i18n";
  import { filledButton } from "#lib/exam/examProgress";
  import { examStepHref } from "#lib/exam/steps";
  import { moduleOn } from "#lib/modules/modules";
  import { examNavContext } from "#lib/stores/shell";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import ReviewProgress, { type ProgressRow } from "#lib/components/verify/ReviewProgress.svelte";
  import { Alert, Badge, Button, EmptyState, Icon, PageShell, Spinner, actionIcons } from "#lib/components/ui";

  interface Props {
    examId: string;
    /** The Whole exams tab: one row for the full review instead of one per exercise. */
    whole?: boolean;
  }

  let { examId, whole = false }: Props = $props();

  const WHOLE = "whole";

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
      errorMsg = errorText(err);
    }
  });

  let byId = $derived(new Map((data?.exercises ?? []).map((ex) => [ex.id, ex])));
  let wholeRow = $derived<ProgressRow | null>(
    data ? { key: WHOLE, label: $t("grading.start.wholeRow"), reviewed: data.submissions.length - data.wholeOpen.size, total: data.submissions.length, tone: "sure" } : null,
  );
  let exerciseRows = $derived<ProgressRow[]>(
    progress.map((p) => {
      const ex = byId.get(p.exerciseId);
      const title = ex?.title || ex?.name || "";
      const tag = ex ? exerciseTag(ex) : "";
      return { key: p.exerciseId, label: title ? `${tag} · ${title}` : tag, reviewed: p.total - p.open, total: p.total, tone: p.aiOpen > 0 ? "unsure" : "sure" };
    }),
  );
  let wholeRows = $derived(wholeRow ? [wholeRow] : []);
  let rows = $derived(whole ? wholeRows : exerciseRows);
  let progressById = $derived(new Map(progress.map((p) => [p.exerciseId, p])));
  let gradedAll = $derived(rows.reduce((s, r) => s + r.reviewed, 0));
  let totalAll = $derived(rows.reduce((s, r) => s + r.total, 0));

  let nav = $derived($examNavContext?.examId === examId ? $examNavContext : null);
  // Only the first row with open work gets the filled button.
  let firstOpen = $derived(rows.find((row) => row.total > row.reviewed)?.key);
  let noScans = $derived(data?.submissions.length === 0);
  let filled = $derived(
    filledButton("grade", { loaded: !!errorMsg || (!!data && !!nav?.loaded), status: data ? { done: !noScans && !firstOpen } : undefined, digitalGrading: nav?.exam?.digitalGrading, noScans }),
  );

  /** The two start links of a row: from the beginning (only with students to walk), and at the first student who still needs grading (only while one does). */
  function startLinks(row: ProgressRow): { begin: string | null; ungraded: string | null } {
    const open = row.total - row.reviewed > 0;
    const any = row.total > 0;
    if (row.key === WHOLE) return { begin: any ? gradeHref(examId, { view: "full" }) : null, ungraded: open ? gradeHref(examId, { view: "full", ungraded: true }) : null };
    return { begin: any ? exercisePassHref(examId, row.key) : null, ungraded: open ? exercisePassHref(examId, row.key, { ungraded: true }) : null };
  }
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="grade" title={$t("grading.start.title")} hint={$t("grading.start.hint")} taskOpen={filled !== "next"} helpTopic="grading" />

  {#if errorMsg}
    <Alert severity="danger" class="mb-6">{$t("grading.start.loadFailed", { message: errorMsg })}</Alert>
  {:else if !data}
    <div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("grading.pass.loading")}</div>
  {:else if data.submissions.length === 0}
    <EmptyState level="h2" title={$t("grading.page.empty")} class="py-16">
      {#snippet actions()}
        {#if $moduleOn("scans") && nav?.exam?.digitalGrading !== false}
          <Button variant={filled === "toScans" ? "solid" : "outlined"} iconRight={actionIcons.next} href={examStepHref(examId, "scan")}>{$t("grading.start.toScans")}</Button>
        {/if}
      {/snippet}
    </EmptyState>
  {:else}
    <ReviewProgress heading={whole ? $t("grading.start.wholeHeading") : $t("grading.start.byExercise")} overall={$t("grading.start.graded", { count: gradedAll, total: totalAll })} {rows} graded>
      {#snippet rowExtra(row)}
        {@const p = progressById.get(row.key)}
        {@const links = startLinks(row)}
        <div class="mt-2 flex flex-wrap items-center gap-2">
          {#if p && p.aiOpen > 0}<Badge severity="warning" size="xs"><Icon icon={faRobot} class="mr-1" />{$t("grading.start.aiOpen", { count: p.aiOpen })}</Badge>{/if}
          {#if links.ungraded}
            <Button size="sm" variant={filled === "gradeNext" && row.key === firstOpen ? "solid" : "outlined"} icon={faForwardFast} href={links.ungraded}>{$t("grading.start.nextUngraded")}</Button>
          {/if}
          {#if links.begin}
            <Button size="sm" variant="outlined" severity="secondary" icon={faPlay} href={links.begin}>{$t("grading.start.fromBeginning")}</Button>
          {/if}
        </div>
      {/snippet}
    </ReviewProgress>
    {#if !whole && progress.length === 0}
      <p class="mt-4 text-sm text-muted">{$t("grading.start.onlyMc")}</p>
    {/if}
  {/if}
</PageShell>
