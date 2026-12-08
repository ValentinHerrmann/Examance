<script lang="ts">
  /** A class-row cell's content: the column's mean with a tiny six-bar strip beneath, how many marks fall on each grade step 1–6 in the grade colours (`distribution` in `insights.ts`). */
  import { t } from "#lib/i18n";
  import type { CourseScale } from "#lib/db/schema";
  import { distribution } from "#lib/gradebook/insights";

  interface Props {
    values: readonly (number | null)[];
    scale: CourseScale;
    /** The column's mean, as shown. */
    mean?: string;
  }

  let { values, scale, mean = "" }: Props = $props();

  let counts = $derived(distribution(values, scale));
  let peak = $derived(Math.max(1, ...counts));
  let label = $derived($t("gradebook.table.distribution", { counts: counts.map((c, i) => `${i + 1}: ${c}`).join(", ") }));
</script>

{#if mean}<span class="block">{mean}</span>{/if}
{#if counts.some((c) => c > 0)}
  <svg viewBox="0 0 36 14" width="36" height="14" class="mx-auto mt-0.5 block" role="img" aria-label={label}>
    <title>{label}</title>
    {#each counts as count, i (i)}
      {#if count > 0}
        {@const h = Math.max(1.5, (count / peak) * 14)}
        <rect x={i * 6 + 0.5} y={14 - h} width="5" height={h} rx="1" fill="var(--color-grade-{i + 1})" />
      {/if}
    {/each}
  </svg>
{/if}
