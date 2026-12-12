<script lang="ts">
  /** One row of a criterion sheet while grading (issue #387): level buttons with their texts (points), the grade picker (grades), or a comment with an optional score. Tapping the chosen level again clears it. */
  import { t } from "#lib/i18n";
  import { Button, Textarea } from "#lib/components/ui";
  import type { GradingScheme, RubricCell, RubricContent, RubricRow } from "#lib/db/schema";
  import { liveValue, rowMaxLevel, usableLevels } from "#lib/gradebook/rubrics";
  import { plainSheetText } from "#lib/gradebook/sheetMarkdown";
  import SheetMarkdown from "#lib/components/rubrics/SheetMarkdown.svelte";
  import GradeValuePicker from "./GradeValuePicker.svelte";

  interface Props {
    row: RubricRow;
    mode: RubricContent["mode"];
    levels: readonly number[];
    scheme: GradingScheme;
    cell: RubricCell | undefined;
    /** A line beside the title: applies to the group, from the group, or differs from it. */
    status?: string;
    /** Puts the group's value back (rows that differ from it). */
    onReset?: () => void;
    onSet: (cell: RubricCell | null) => void;
  }

  let { row, mode, levels, scheme, cell, status = undefined, onReset = undefined, onSet }: Props = $props();

  let isComment = $derived(row.kind === "comment");
  let scored = $derived(!isComment || !!row.scored);
  /** A dormant value (#437) shows as empty, with the old value as a note; picking replaces it. */
  let value = $derived(liveValue(cell));
  let dormant = $derived(cell?.dormant && typeof cell.value === "number" ? cell.value : undefined);
  /** Levels above it are bonus. */
  let plainTitle = $derived(plainSheetText(row.title));
  let fullMarks = $derived(rowMaxLevel({ levels: [...levels] }, row));
  /** Empty bonus levels are no field; a value stored on one stays shown so it can be cleared. */
  let shown = $derived(levels.map((level, i) => ({ level, i })).filter(({ level }) => usableLevels({ levels: [...levels] }, row).includes(level) || level === value));
  const tone = (on: boolean) => (on ? "border-primary bg-primary text-primary-contrast" : "border-line bg-surface-raised text-content hover:bg-surface-inset");

  function pickLevel(level: number) {
    onSet(value === level && !cell?.text ? null : { value: value === level ? undefined : level, text: cell?.text });
  }

  function setText(text: string) {
    const next: RubricCell = { value: cell?.value, text: text.trim() || undefined, ...(cell?.dormant ? { dormant: true as const } : {}) };
    onSet(next.value === undefined && !next.text ? null : next);
  }
</script>

<div class="flex flex-col gap-1 py-1.5">
  <div class="flex flex-wrap items-baseline gap-x-2">
    <SheetMarkdown inline text={row.title} class="font-semibold" />
    {#if mode === "points" && scored && (row.factor ?? 1) !== 1}<span class="text-sm text-muted">× {row.factor}</span>{/if}
    {#if status}<span class="text-xs text-muted">{status}</span>{/if}
    {#if onReset}<Button size="sm" variant="text" onClick={onReset}>{$t("gradebook.rubric.reset")}</Button>{/if}
  </div>
  {#if row.description}<SheetMarkdown text={row.description} class="text-xs text-muted" />{/if}
  {#if dormant !== undefined}<p class="m-0 text-xs text-warning-fg">{$t("gradebook.rubric.dormant", { value: dormant })}</p>{/if}
  {#if scored && mode === "points"}
    <div class="grid gap-1" style="grid-template-columns: repeat({shown.length}, minmax(0, 1fr))" role="group" aria-label={plainTitle}>
      {#each shown as { level, i } (i)}
        <button
          type="button"
          aria-pressed={value === level}
          class="flex min-h-9 cursor-pointer flex-col items-center rounded-md border px-1 py-0.5 pointer-coarse:min-h-11 text-center transition-colors {tone(value === level)}"
          onclick={() => pickLevel(level)}
        >
          <span class="font-semibold tabular-nums">{level}{#if !isComment && level > fullMarks}<span class="ms-1 text-xs font-normal">{$t("rubrics.pdf.bonus")}</span>{/if}</span>
          {#if !isComment && row.levelTexts?.[i]}<SheetMarkdown text={row.levelTexts[i]} class="text-xs leading-tight" />{/if}
        </button>
      {/each}
    </div>
  {:else if scored}
    <GradeValuePicker scale={scheme.scale} {scheme} size="sm" tendencies={false} {value} label={plainTitle} onPick={(m) => onSet(m.value === undefined && !cell?.text ? null : { value: m.value, text: cell?.text })} />
  {/if}
  {#if isComment}
    {#key cell?.text}
      <Textarea size="sm" value={cell?.text ?? ""} rows={1} aria-label={plainTitle} placeholder={$t("rubrics.pdf.comment")} onchange={(e: Event) => setText((e.currentTarget as HTMLTextAreaElement).value)} />
    {/key}
  {/if}
</div>
