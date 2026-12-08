<script module lang="ts">
  export interface ChartRow {
    /** Shown in the dot's tooltip. */
    label: string;
    value: number | null;
    ref?: number | null;
    min?: number;
    max?: number;
  }
</script>

<script lang="ts">
  /** A grade timeline (docs/dev/gradebook.md "Visualisation"): one line with dots in the grade colours, an optional faint reference line (class mean) and min–max band, term dividers. Better marks are always up. `compact` is the table's sparkline. */
  import type { CourseScale } from "#lib/db/schema";
  import { gradeStep } from "#lib/gradebook/scales";
  import { chartDepth } from "#lib/gradebook/insights";

  interface Props {
    rows: readonly ChartRow[];
    scale: CourseScale;
    ariaLabel: string;
    compact?: boolean;
    /** Index of the first row of a new section (term), with its name. */
    boundaries?: readonly { at: number; label: string }[];
    format?: (value: number) => string;
    refLabel?: string;
    /** The compact chart's width in pixels. */
    compactWidth?: number;
  }

  let { rows, scale, ariaLabel, compact = false, boundaries = [], format = String, refLabel = "", compactWidth = 84 }: Props = $props();

  let padL = $derived(compact ? 3 : 28);
  let padR = $derived(compact ? 3 : 10);
  let padT = $derived(compact ? 3 : 18);
  let padB = $derived(compact ? 3 : 10);
  let width = $derived(compact ? compactWidth : Math.max(320, rows.length * 36 + 38));
  let height = $derived(compact ? 26 : 180);
  let plotW = $derived(width - padL - padR);
  let plotH = $derived(height - padT - padB);

  const x = (i: number) => padL + (rows.length <= 1 ? plotW / 2 : (i * plotW) / (rows.length - 1));
  /** Up = better: grade 1 and 15 points at the top. */
  const y = (v: number) => padT + chartDepth(v, scale) * plotH;
  function path(pick: (r: ChartRow) => number | null | undefined): string {
    return rows
      .flatMap((r, i) => {
        const v = pick(r);
        return v === null || v === undefined ? [] : [`${x(i).toFixed(1)},${y(v).toFixed(1)}`];
      })
      .map((p, i) => (i ? "L" : "M") + p)
      .join("");
  }
  let line = $derived(path((r) => r.value));
  let refLine = $derived(path((r) => r.ref));
  let band = $derived.by(() => {
    const pts = rows.map((r, i) => ({ i, r })).filter(({ r }) => r.min !== undefined && r.max !== undefined);
    if (pts.length < 2) return "";
    const top = pts.map(({ i, r }) => `${x(i).toFixed(1)},${y(r.max as number).toFixed(1)}`);
    const bottom = [...pts].reverse().map(({ i, r }) => `${x(i).toFixed(1)},${y(r.min as number).toFixed(1)}`);
    return `M${top.join("L")}L${bottom.join("L")}Z`;
  });
  let ticks = $derived(scale === "points15" ? [15, 10, 5, 0] : [1, 2, 3, 4, 5, 6]);
  const tip = (r: ChartRow) => `${r.label}: ${r.value === null ? "–" : format(r.value)}` + (r.ref !== undefined && r.ref !== null && refLabel ? ` (${refLabel} ${format(r.ref)})` : "");
</script>

<svg viewBox="0 0 {width} {height}" width={compact ? width : undefined} height={compact ? height : undefined} class={compact ? "block" : "block h-auto w-full"} role="img" aria-label={ariaLabel}>
  {#if !compact}
    {#each ticks as tick (tick)}
      <line x1={padL} x2={width - padR} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" stroke-width="1" />
      <text x={padL - 6} y={y(tick)} dy="0.32em" text-anchor="end" font-size="10" fill="var(--color-muted)">{tick}</text>
    {/each}
    {#each boundaries as b (b.at)}
      {@const bx = b.at === 0 ? padL : (x(b.at - 1) + x(b.at)) / 2}
      {#if b.at > 0}<line x1={bx} x2={bx} y1={padT - 4} y2={height - padB} stroke="var(--color-line-strong)" stroke-dasharray="3 3" />{/if}
      <text x={bx + 4} y={padT - 6} font-size="10" fill="var(--color-muted)">{b.label}</text>
    {/each}
  {/if}
  {#if band}<path d={band} fill="var(--color-muted)" fill-opacity="0.14" />{/if}
  {#if refLine}<path d={refLine} fill="none" stroke="var(--color-muted)" stroke-width={compact ? 1 : 1.5} stroke-dasharray="3 2" stroke-opacity="0.8" />{/if}
  {#if line}<path d={line} fill="none" stroke="var(--color-content)" stroke-width={compact ? 1.25 : 2} stroke-linejoin="round" stroke-linecap="round" />{/if}
  {#each rows as r, i (i)}
    {#if r.value !== null}
      <circle cx={x(i)} cy={y(r.value)} r={compact ? 2.25 : 4.5} fill="var(--color-grade-{gradeStep(r.value, scale)})" stroke="var(--color-surface-raised)" stroke-width={compact ? 0.75 : 2} />
      {#if !compact}<circle cx={x(i)} cy={y(r.value)} r="12" fill="transparent"><title>{tip(r)}</title></circle>{/if}
    {/if}
  {/each}
</svg>
