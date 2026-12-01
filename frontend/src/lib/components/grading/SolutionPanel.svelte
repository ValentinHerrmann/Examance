<script lang="ts">
  // The current exercise's sample solution beside the scan (issue #237): in the rail on the controls' side, so the writing side stays free.
  import { untrack } from "svelte";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { SolutionPreview } from "#lib/grading/solutionPreview.svelte";
  import { t } from "#lib/i18n";
  import { faXmark } from "@fortawesome/free-solid-svg-icons";
  import { Button, Modal, Spinner } from "#lib/components/ui";
  import ZoomableImage from "#lib/components/ZoomableImage.svelte";

  interface Props {
    /** The student's exercises (their version). */
    exercises: ExerciseRecord[];
    /** In an exercise pass, its exercise; otherwise the active one of the grading store. */
    exerciseId?: string | null;
    class?: string;
  }

  let { exercises, exerciseId = null, class: className = "" }: Props = $props();

  const preview = new SolutionPreview();
  let enlarged: string | null = $state(null);

  let activeId = $derived(exerciseId ?? $gradingStore.activeExerciseId);
  let exercise = $derived(exercises.find((ex) => ex.id === activeId) ?? null);
  let title = $derived(exercise ? $t("grading.solution.titleFor", { tag: exerciseTag(exercise) }) : $t("grading.solution.title"));

  function close() {
    preview.cancel();
    gradingStore.setSolutionShown(false);
  }

  $effect.pre(() => {
    const ex = exercise;
    untrack(() => void preview.show(ex));
  });
</script>

<section
  class="z-30 flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden rounded-md border border-line bg-surface-raised max-h-[40dvh] md:max-h-full md:w-64 md:self-start md:shadow-md {className}"
  aria-label={$t("grading.solution.title")}
  data-solution-panel
>
  <div class="flex shrink-0 items-center gap-1 border-b border-line py-1 pr-1 pl-2">
    <h2 class="min-w-0 flex-1 truncate text-sm font-semibold text-content" title={title}>{title}</h2>
    <Button size="sm" variant="text" severity="secondary" iconOnly icon={faXmark} onClick={close} title={$t("grading.solution.close")} ariaLabel={$t("grading.solution.close")} />
  </div>
  <div class="min-h-0 flex-1 overflow-y-auto p-2 text-sm text-muted">
    {#if preview.status === "loading"}
      <p class="flex items-center gap-2"><Spinner />{$t("grading.solution.loading")}</p>
    {:else if preview.status === "ready"}
      <div class="flex flex-col gap-2">
        {#each preview.images as src, i (i)}
          <button type="button" class="block w-full cursor-zoom-in rounded-sm border border-line" title={$t("grading.solution.enlarge")} onclick={() => (enlarged = src)}>
            <img {src} alt={title} class="block w-full" />
          </button>
        {/each}
      </div>
    {:else if preview.status === "none"}
      <p>{$t("grading.solution.none")}</p>
    {:else if preview.status === "failed"}
      <p>{$t("grading.solution.failed")}</p>
    {:else}
      <p>{$t("grading.solution.pickExercise")}</p>
    {/if}
  </div>
</section>

<Modal open={enlarged !== null} size="large" tall {title} closeOnBackdrop onClose={() => (enlarged = null)}>
  {#if enlarged}
    <ZoomableImage src={enlarged} alt={title} />
  {/if}
</Modal>
