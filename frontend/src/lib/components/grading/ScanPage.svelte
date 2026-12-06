<script lang="ts">
  // One page of the grading scan stack: scan, focus dimming and annotation canvases; an exercise pass shows only its band (issue #236). The canvases keep their full page size, so stroke coordinates and pointer mapping never change.
  import { faChevronDown, faChevronUp } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Icon } from "#lib/components/ui";
  import type { PageCrop } from "./exerciseFocus";
  import { GHOST_SIZE } from "./ScanCanvasViewer";

  interface Props {
    page: number;
    width: number;
    height: number;
    crop?: PageCrop;
    el?: HTMLDivElement;
    scan?: HTMLCanvasElement;
    focus?: HTMLCanvasElement;
    overlay?: HTMLCanvasElement;
    /** The tool's small hover shadow (issue #394), moved under the pointer by the viewer; never a full-size canvas, for the iPad canvas cap. */
    ghost?: HTMLCanvasElement;
    /** Opens or closes the pass's writing space (the bar above its first page). */
    onToggleWriting?: () => void;
  }

  let { page, width, height, crop, el = $bindable(), scan = $bindable(), focus = $bindable(), overlay = $bindable(), ghost = $bindable(), onToggleWriting }: Props = $props();

  let band = $derived(crop?.kind === "band" ? crop : null);
  let writing = $derived(crop?.kind === "writing" ? crop : null);
</script>

{#if writing && writing.bar > 0}
  <!-- One bar for the whole writing space: extra pages stay out of the way until the teacher opens them. The scan stack cancels touches (no click on iPad), so the pointer opens it; a click with detail 0 is the keyboard. -->
  <button
    type="button"
    class="flex min-h-9 w-full items-center justify-between gap-2 rounded-md border border-dashed border-line bg-surface-raised px-3 py-1.5 text-sm text-content hover:border-primary pointer-coarse:min-h-11"
    aria-expanded={writing.open}
    onpointerdown={(e) => e.stopPropagation()}
    onpointerup={(e) => (e.stopPropagation(), onToggleWriting?.())}
    onclick={(e) => { if (e.detail === 0) onToggleWriting?.(); }}
  >
    <span>{$t("grading.pass.writingSpace", { count: writing.bar })}</span>
    <span class="inline-flex items-center gap-1 text-xs text-muted">
      {writing.open ? $t("grading.pass.writingHide") : $t("grading.pass.writingShow")}<Icon icon={writing.open ? faChevronUp : faChevronDown} />
    </span>
  </button>
{/if}

<div
  bind:this={el}
  class="relative {crop?.kind === 'hidden' || (writing && !writing.open) ? 'hidden' : ''} {band ? 'overflow-hidden rounded-sm shadow-md' : ''}"
  style={band ? `aspect-ratio: ${width} / ${band.bottom - band.top}` : undefined}
  data-page={page}
>
  <div class="relative" style={band ? `transform: translateY(-${(band.top / height) * 100}%)` : undefined}>
    <canvas bind:this={scan} {width} {height} class="block h-auto w-full rounded-sm bg-surface-raised {band ? '' : 'shadow-md'}"></canvas>
    <canvas bind:this={focus} {width} {height} class="pointer-events-none absolute top-0 left-0 h-full w-full rounded-sm" aria-hidden="true"></canvas>
    <canvas bind:this={overlay} {width} {height} class="absolute top-0 left-0 h-full w-full touch-none"></canvas>
    <canvas bind:this={ghost} width={GHOST_SIZE} height={GHOST_SIZE} class="pointer-events-none absolute hidden" aria-hidden="true"></canvas>
  </div>
</div>
