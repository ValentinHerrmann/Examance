<script lang="ts">
  /** One row of a criterion sheet while grading (issue #387): level buttons with their texts (points), the grade picker (grades), or a comment with an optional score. Tapping the chosen level again clears it. */
  import { t } from "#lib/i18n";
  import { Button, Textarea } from "#lib/components/ui";
  import type { GradingScheme, RubricCell, RubricContent, RubricRow } from "#lib/db/schema";
  import GradeValuePicker from "./GradeValuePicker.svelte";

  interface Props {
    row: RubricRow;
    mode: RubricContent["mode"];
    levels: readonly number[];
    scheme: GradingScheme;
    cell: RubricCell | undefined;
    /** Set by the team for everyone: shown, never changed here. */
    locked?: boolean;
    /** A line under the title: from the team, or differs from it. */
    status?: string;
    /** Puts the team's value back (rows that differ from it). */
    onReset?: () => void;
    onSet: (cell: RubricCell | null) => void;
  }

  let { row, mode, levels, scheme, cell, locked = false, status = undefined, onReset = undefined, onSet }: Props = $props();

  let isComment = $derived(row.kind === "comment");
  let scored = $derived(!isComment || !!row.scored);
  const tone = (on: boolean) => (on ? "border-primary bg-primary text-primary-contrast" : "border-line bg-surface-raised text-content hover:bg-surface-inset");

  function pickLevel(level: number) {
    onSet(cell?.value === level && !cell.text ? null : { value: cell?.value === level ? undefined : level, text: cell?.text });
  }

  function setText(text: string) {
    const next = { value: cell?.value, text: text.trim() || undefined };
    onSet(next.value === undefined && !next.text ? null : next);
  }
</script>

<div class="flex flex-col gap-2 py-3">
  <div class="flex flex-wrap items-baseline gap-x-2">
    <span class="font-semibold">{row.title}</span>
    {#if mode === "points" && scored && (row.factor ?? 1) !== 1}<span class="text-sm text-muted">× {row.factor}</span>{/if}
    {#if status}<span class="text-xs text-muted">{status}</span>{/if}
    {#if onReset}<Button size="sm" variant="text" onClick={onReset}>{$t("gradebook.rubric.reset")}</Button>{/if}
  </div>
  {#if row.description}<p class="m-0 text-sm text-muted">{row.description}</p>{/if}
  {#if scored && mode === "points"}
    <div class="grid gap-1" style="grid-template-columns: repeat({levels.length}, minmax(0, 1fr))" role="group" aria-label={row.title}>
      {#each levels as level, i (i)}
        <button
          type="button"
          disabled={locked}
          aria-pressed={cell?.value === level}
          class="flex min-h-11 cursor-pointer flex-col items-center gap-0.5 rounded-md border p-1 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-60 {tone(cell?.value === level)}"
          onclick={() => pickLevel(level)}
        >
          <span class="font-semibold tabular-nums">{level}</span>
          {#if !isComment && row.levelTexts?.[i]}<span class="text-xs leading-tight">{row.levelTexts[i]}</span>{/if}
        </button>
      {/each}
    </div>
  {:else if scored}
    <GradeValuePicker scale={scheme.scale} {scheme} size="sm" value={cell?.value} disabled={locked} label={row.title} onPick={(m) => onSet(m.value === undefined && !cell?.text ? null : { value: m.value, text: cell?.text })} />
  {/if}
  {#if isComment}
    {#key cell?.text}
      <Textarea value={cell?.text ?? ""} rows={2} disabled={locked} aria-label={row.title} placeholder={$t("rubrics.pdf.comment")} onchange={(e: Event) => setText((e.currentTarget as HTMLTextAreaElement).value)} />
    {/key}
  {/if}
</div>
