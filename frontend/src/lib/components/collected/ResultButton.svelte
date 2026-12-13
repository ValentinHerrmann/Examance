<script lang="ts">
  /** A student's result on a collected grade (issue #443): percentage and grade, a pen when typed by hand; a tap opens the grade editor. */
  import { faPenToSquare } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Icon } from "#lib/components/ui";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { formatEntry } from "#lib/gradebook/scales";

  interface Props {
    item: GradeItemRecord;
    scheme: GradingScheme;
    studentId: string;
    studentName: string;
    entry: GradeEntryRecord | undefined;
    percent: string;
    readonly: boolean;
    onOpen: (studentId: string, el: HTMLElement) => void;
  }

  let { item, scheme, studentId, studentName, entry, percent, readonly, onOpen }: Props = $props();
</script>

<button
  type="button"
  data-result={studentId}
  class="inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-start hover:bg-surface-inset disabled:hover:bg-transparent pointer-coarse:min-h-11"
  disabled={readonly}
  aria-label={$t("collected.scores.resultLabel", { student: studentName })}
  onclick={(e) => onOpen(studentId, e.currentTarget)}
>
  <span class="text-muted tabular-nums">{percent}</span>
  <span class="font-semibold">{entry ? formatEntry(entry, item, scheme) : ""}</span>
  {#if entry?.override}<span title={$t("collected.scores.legend.override")}><Icon icon={faPenToSquare} class="text-accent" /></span>{/if}
</button>
