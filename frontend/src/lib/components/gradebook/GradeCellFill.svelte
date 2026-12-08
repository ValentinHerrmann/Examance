<script lang="ts">
  /** The row's development graph as one grade cell's fill (docs/dev/gradebook.md "Visualisation"): filled up to the cell's height in its middle half, flowing smoothly into the neighbours across the cell edges; a bridged gap is grey. Decoration only; the parent cell is `relative`. */
  import type { CourseScale } from "#lib/db/schema";
  import { chartDepth, type FillSegment } from "#lib/gradebook/insights";
  import { gradeStep } from "#lib/gradebook/scales";

  interface Props {
    segment: FillSegment | null;
    scale: CourseScale;
  }

  let { segment, scale }: Props = $props();

  /** Top edge of the fill: the best mark leaves 8 % free above, the worst still shows an 8 % strip. */
  const y = (v: number) => 8 + chartDepth(v, scale) * 84;

  let path = $derived.by(() => {
    const pieces = segment?.pieces ?? [];
    if (!pieces.length) return "";
    const [first, last] = [pieces[0], pieces[pieces.length - 1]];
    const curves = pieces.map((p) => {
      const third = (p.x1 - p.x0) / 3;
      return `C${p.x0 + third} ${y(p.c1)} ${p.x1 - third} ${y(p.c2)} ${p.x1} ${y(p.y1)}`;
    });
    return `M${first.x0} 100 L${first.x0} ${y(first.y0)} ${curves.join(" ")} L${last.x1} 100 Z`;
  });
</script>

{#if segment}
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" class="pointer-events-none absolute inset-0 h-full w-full">
    <path d={path} fill={segment.value === null ? "var(--color-muted)" : `var(--color-grade-${gradeStep(segment.value, scale)})`} fill-opacity={segment.value === null ? 0.25 : 0.45} />
  </svg>
{/if}
