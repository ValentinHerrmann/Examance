<script lang="ts" module>
  /** One bar: `tone` picks its colour while items are open (danger, warning, primary). */
  export interface ProgressRow {
    key: string;
    label: string;
    reviewed: number;
    total: number;
    tone: "failed" | "unsure" | "sure";
  }
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";

  /** How far the check queues are reviewed (issues #212, #368): side by side from `md`; a queue with nothing left turns green, only open ones keep their alert colour. */
  interface Props {
    heading: string;
    /** The line beside the heading, e.g. "12 of 40 reviewed". */
    overall: string;
    rows: ProgressRow[];
    /** Below a row's bar: its actions and extra counts (the grading start page, issue #236). */
    rowExtra?: Snippet<[ProgressRow]>;
    /** Counts done items as graded instead of reviewed (the grading start page). */
    graded?: boolean;
    class?: string;
  }

  let { heading, overall, rows: input, rowExtra, graded = false, class: className = "" }: Props = $props();

  const OPEN = {
    failed: { bar: "bg-danger", text: "text-danger-fg" },
    unsure: { bar: "bg-warning", text: "text-warning-fg" },
    sure: { bar: "bg-primary", text: "text-accent" },
  } as const;
  const DONE = { bar: "bg-success", text: "text-success-fg" };
  // Literal class strings per row count, so Tailwind sees them.
  const COLUMNS = ["", "", "md:grid-cols-2", "md:grid-cols-3"] as const;

  let rows = $derived(
    input.map((r) => {
      const remaining = r.total - r.reviewed;
      return { ...r, remaining, pct: r.total > 0 ? Math.round((r.reviewed / r.total) * 100) : 100, tone: remaining > 0 ? OPEN[r.tone] : DONE };
    }),
  );
  const titleId = $props.id();
</script>

<section class="min-w-0 rounded-xl bg-surface-raised p-4 shadow-sm {className}" aria-labelledby={titleId}>
  <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
    <h2 id={titleId} class="m-0 text-sm font-semibold text-content">{heading}</h2>
    <span class="text-xs text-muted">{overall}</span>
  </div>
  <div class="grid grid-cols-1 gap-x-6 gap-y-3 {COLUMNS[Math.min(rows.length, 3)]}">
    {#each rows as row, i (row.key)}
      <div class="min-w-0">
        <div class="mb-1 flex items-center justify-between gap-2 text-xs">
          <span class="font-medium {row.tone.text}">{row.label}</span>
          <span class="font-mono text-muted">
            {$t(graded ? "grading.start.gradedOf" : "scanning.overview.progressReviewedOf", { reviewed: row.reviewed, total: row.total })}
            {#if row.remaining > 0}
              <span class="ml-1 rounded-md bg-surface-inset px-1.5 py-0.5 font-semibold text-content">{$t("scanning.overview.progressRemaining", { count: row.remaining })}</span>
            {:else if row.total > 0}
              <span class="ml-1 rounded-md bg-success/20 px-1.5 py-0.5 font-semibold text-success-fg">{$t("scanning.overview.progressDone")}</span>
            {/if}
          </span>
        </div>
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-inset">
          <div class="h-full rounded-full {row.tone.bar} transition-all" style="width: {row.pct}%"></div>
        </div>
        {@render rowExtra?.(input[i])}
      </div>
    {/each}
  </div>
</section>
