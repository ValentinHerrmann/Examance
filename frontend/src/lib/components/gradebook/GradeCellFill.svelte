<script lang="ts">
  /** The row's development graph as one grade cell's fill (docs/dev/gradebook.md "Visualisation"): filled up to the cell's height in its middle half, sloping in the outer quarters to meet the neighbours. Decoration only; the parent cell is `relative`. */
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
    if (!segment) return "";
    const mid = y(segment.mid);
    const left = segment.left === null ? mid : y(segment.left);
    const right = segment.right === null ? mid : y(segment.right);
    return `M0 100 L0 ${left} C12.5 ${left} 12.5 ${mid} 25 ${mid} L75 ${mid} C87.5 ${mid} 87.5 ${right} 100 ${right} L100 100 Z`;
  });
</script>

{#if segment}
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" class="pointer-events-none absolute inset-0 h-full w-full">
    <path d={path} fill="var(--color-grade-{gradeStep(segment.mid, scale)})" fill-opacity={segment.own ? 0.45 : 0.2} />
  </svg>
{/if}
