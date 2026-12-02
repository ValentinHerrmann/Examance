<script lang="ts">
  // The current exercise's sample solution beside the scan (issue #237): in the rail on the controls' side, so the writing side stays free.
  import { untrack, type Snippet } from "svelte";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { exerciseTag } from "#lib/grading/scoreEdits";
  import { SolutionPreview } from "#lib/grading/solutionPreview.svelte";
  import { t } from "#lib/i18n";
  import { faXmark } from "@fortawesome/free-solid-svg-icons";
  import { Button, Modal, Spinner } from "#lib/components/ui";
  import ZoomableImage from "#lib/components/ZoomableImage.svelte";
  import type { ControlsSide } from "#lib/stores/capabilities";
  import { resizeDrag } from "#lib/utils/resizeDrag";

  interface Props {
    /** The student's exercises (their version). */
    exercises: ExerciseRecord[];
    /** In an exercise pass, its exercise; otherwise the active one of the grading store. */
    exerciseId?: string | null;
    /** Width from `md` in pixels; the workspace clamps and stores it. */
    width: number;
    /** The rail's side: the handle sits on the edge facing the scan. */
    side: ControlsSide;
    onResize: (width: number) => void;
    onResizeEnd: () => void;
    /** Above the title: the full review's score strip (`ScoreCard strip`); capped at half the column. */
    top?: Snippet;
    class?: string;
  }

  let { exercises, exerciseId = null, width, side, onResize, onResizeEnd, top, class: className = "" }: Props = $props();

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
  class="relative z-30 flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden rounded-md border border-line bg-surface-raised max-h-[40dvh] md:h-full md:max-h-full md:w-(--solution-w) md:shadow-md {className}"
  style="--solution-w: {Math.round(width)}px"
  aria-label={$t("grading.solution.title")}
  data-solution-panel
>
  <!-- Drag the edge facing the scan to resize (issue #237); arrow keys when focused. -->
  <button
    type="button"
    class="absolute inset-y-0 z-10 hidden w-2 cursor-col-resize touch-none hover:bg-accent/30 focus-visible:bg-accent/30 focus-visible:outline-none md:block pointer-coarse:w-4 {side === 'left' ? 'right-0' : 'left-0'}"
    aria-label={$t("grading.solution.resize")}
    title={$t("grading.solution.resize")}
    use:resizeDrag={{ width: () => width, direction: side === "left" ? 1 : -1, onResize, onEnd: onResizeEnd }}
  ></button>
  {#if top}
    <div class="flex max-h-[50%] min-h-0 shrink-0 flex-col overflow-y-auto border-b border-line">{@render top()}</div>
  {/if}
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
