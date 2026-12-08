<script lang="ts">
  /** A term's report grade for one student (docs/dev/gradebook.md "Visualisation"): the grade the teacher set, tinted; else the suggestion from the term average, muted in the grade colour, with a mark when it could also be the better grade. A tap opens the cell editor. */
  import { t } from "#lib/i18n";
  import { faArrowsUpDown } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { reportSuggestion } from "#lib/gradebook/insights";
  import { gradeTextStyle, tintStyle } from "#lib/gradebook/gradebookView";
  import { entryValue, formatEntry, formatGrade } from "#lib/gradebook/scales";

  interface Props {
    scheme: GradingScheme;
    /** The term's report-grade item; missing until it is known. */
    item?: GradeItemRecord;
    entry?: GradeEntryRecord;
    /** The term average the suggestion comes from. */
    average: number | null;
    sid: string;
    studentName: string;
    readonly: boolean;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
  }

  let { scheme, item = undefined, entry = undefined, average, sid, studentName, readonly, onCell }: Props = $props();

  const show = (v: number) => (scheme.scale === "grades" ? formatGrade(v) : String(v));
  let set = $derived(entry && item ? { text: formatEntry(entry, item, scheme), value: entryValue(entry, item, scheme) } : null);
  let suggestion = $derived(!set && average !== null ? reportSuggestion(average, scheme.scale) : null);
  let alsoTip = $derived(suggestion?.alternative === undefined ? "" : $t("gradebook.table.couldAlsoBe", { grade: show(suggestion.alternative) }));
  let label = $derived.by(() => {
    const base = $t("gradebook.table.finalLabel", { student: studentName });
    if (set) return `${base}: ${set.text}`;
    if (!suggestion) return base;
    return `${base}, ${$t("gradebook.table.suggestionLabel", { grade: show(suggestion.grade) })}` + (alsoTip ? `, ${alsoTip}` : "");
  });
</script>

<button
  type="button"
  class="min-h-8 w-full min-w-10 cursor-pointer rounded-md border-0 bg-transparent tabular-nums hover:bg-surface-inset disabled:cursor-default pointer-coarse:min-h-11"
  style={set ? tintStyle(set.value, scheme.scale) : ""}
  disabled={readonly || !item}
  aria-label={label}
  data-cell={item ? `${item.id}|${sid}` : undefined}
  onclick={(e) => item && onCell(item, sid, e.currentTarget)}
>
  {#if set}
    <span class="font-bold">{set.text}</span>
  {:else if suggestion}
    <span class="inline-flex items-center gap-0.5 italic" title={$t("gradebook.table.suggestion")} style={gradeTextStyle(suggestion.grade, scheme.scale)}
      >{show(suggestion.grade)}{#if alsoTip}<span class="text-xs text-muted" title={alsoTip}><Icon icon={faArrowsUpDown} /></span>{/if}</span
    >
  {/if}
</button>
