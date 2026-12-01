<script lang="ts">
  // One page of the grading scan stack: scan, focus dimming and annotation canvases; an exercise pass shows only its band (issue #236). The canvases keep their full page size, so stroke coordinates and pointer mapping never change.
  import type { PageCrop } from "./exerciseFocus";

  interface Props {
    page: number;
    width: number;
    height: number;
    crop?: PageCrop;
    el?: HTMLDivElement;
    scan?: HTMLCanvasElement;
    focus?: HTMLCanvasElement;
    overlay?: HTMLCanvasElement;
  }

  let { page, width, height, crop, el = $bindable(), scan = $bindable(), focus = $bindable(), overlay = $bindable() }: Props = $props();

  let band = $derived(crop?.kind === "band" ? crop : null);
</script>

<div
  bind:this={el}
  class="relative {crop?.kind === 'hidden' ? 'hidden' : ''} {band ? 'overflow-hidden rounded-sm shadow-md' : ''}"
  style={band ? `aspect-ratio: ${width} / ${band.bottom - band.top}` : undefined}
  data-page={page}
>
  <div class="relative" style={band ? `transform: translateY(-${(band.top / height) * 100}%)` : undefined}>
    <canvas bind:this={scan} {width} {height} class="block h-auto w-full rounded-sm bg-surface-raised {band ? '' : 'shadow-md'}"></canvas>
    <canvas bind:this={focus} {width} {height} class="pointer-events-none absolute top-0 left-0 h-full w-full rounded-sm" aria-hidden="true"></canvas>
    <canvas bind:this={overlay} {width} {height} class="absolute top-0 left-0 h-full w-full cursor-crosshair touch-none"></canvas>
  </div>
</div>
