<script lang="ts">
  // Objections by exercise (issue #236, docs/dev/grading_by_exercise.md): for scanned exams, one exercise pass per exercise with open objections, each student's cropped scan in turn. Paper exams show nothing here; their objections are answered in the list below.
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faComments } from "@fortawesome/free-solid-svg-icons";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { passProgress, type ExerciseProgress } from "#lib/grading/exercisePass";
  import { loadPassData } from "#lib/grading/exercisePassLoad";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { exercisePassHref } from "#lib/utils/links";
  import { t } from "#lib/i18n";
  import { Alert, Button } from "#lib/components/ui";

  let { examId }: { examId: string } = $props();

  // Raw: derived from loaded records, read only.
  let rows = $state.raw<{ id: string; label: string; count: number }[]>([]);
  let unreadable = $state(false);

  onMount(async () => {
    await awaitSessionReady();
    if (!get(isUnlocked)) return;
    try {
      const d = await loadPassData(examId, get(sessionStore).sessionKey, true);
      // Paper grading (no scans) answers objections in the list only.
      if (d.exam.digitalGrading === false || !d.submissions.some((s) => s.hasScan || s.scanCt)) return;
      if (d.objections === null) {
        unreadable = true;
        return;
      }
      const progress: ExerciseProgress[] = passProgress(examId, d.exercises, d.studentsOf, d.objections);
      const byId = new Map(d.exercises.map((ex) => [ex.id, ex]));
      rows = progress.filter((p) => p.objections > 0).map((p) => {
        const ex = byId.get(p.exerciseId)!;
        const title = ex.title || ex.name || "";
        return { id: p.exerciseId, label: title ? `${exerciseTag(ex)} · ${title}` : exerciseTag(ex), count: p.objections };
      });
    } catch (err) {
      // Only a shortcut: the list below still shows every objection.
      console.error("[review] objections by exercise did not load:", err);
    }
  });
</script>

{#if unreadable}
  <Alert severity="warning" class="mb-4">{$t("review.byExercise.unreadable")}</Alert>
{:else if rows.length > 0}
  <section class="mb-6 rounded-xl border border-line bg-surface-raised p-4" aria-labelledby="objections-by-exercise">
    <h2 id="objections-by-exercise" class="m-0 text-base font-semibold text-content">{$t("review.byExercise.title")}</h2>
    <p class="mt-1 mb-3 text-sm text-muted">{$t("review.byExercise.hint")}</p>
    <ul class="m-0 flex list-none flex-col gap-2 p-0">
      {#each rows as row (row.id)}
        <li class="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <span class="min-w-0 truncate text-sm font-medium text-content">{row.label}</span>
          <Button size="sm" variant="outlined" severity="secondary" icon={faComments} href={exercisePassHref(examId, row.id, { objections: true })}>{$t("review.byExercise.open", { count: row.count })}</Button>
        </li>
      {/each}
    </ul>
  </section>
{/if}
