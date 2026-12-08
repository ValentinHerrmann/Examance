<script lang="ts">
  /** The faint development line behind one grade cell (docs/dev/gradebook.md "Visualisation"): the row's line from the cell's start edge through its middle to its end edge, with a dot in the grade colour where the cell has a value. Decoration only; the parent cell is `relative`. */
  import type { CourseScale } from "#lib/db/schema";
  import { chartDepth, type TraceSegment } from "#lib/gradebook/insights";
  import { gradeStep } from "#lib/gradebook/scales";

  interface Props {
    segment: TraceSegment | null;
    scale: CourseScale;
  }

  let { segment, scale }: Props = $props();

  /** The line keeps 15 % off the top and bottom edges so the dot never clips. */
  const y = (v: number) => 15 + chartDepth(v, scale) * 70;
</script>

{#if segment}
  {@const mid = y(segment.mid)}
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" class="pointer-events-none absolute inset-0 h-full w-full">
    <g stroke="var(--color-content)" stroke-opacity="0.35" stroke-width="1.25" vector-effect="non-scaling-stroke" fill="none">
      {#if segment.left !== null}<line x1="0" y1={y(segment.left)} x2="50" y2={mid} vector-effect="non-scaling-stroke" />{/if}
      {#if segment.right !== null}<line x1="50" y1={mid} x2="100" y2={y(segment.right)} vector-effect="non-scaling-stroke" />{/if}
    </g>
    {#if segment.own}
      <!-- A zero-length round-capped line stays a circle however the cell stretches the drawing. -->
      <line x1="50" y1={mid} x2="50" y2={mid} stroke="var(--color-grade-{gradeStep(segment.mid, scale)})" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="0.8" />
    {/if}
  </svg>
{/if}
