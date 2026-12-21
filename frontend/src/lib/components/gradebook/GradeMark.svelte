<script lang="ts">
  /** One student's mark on one item, as the table cell and the phone card's chip show it: the grade (points beneath), * for a note, ≠ when a taken-over grade moved on, muted italic while it does not count yet. The grade sits on a small badge so the cell's fill never washes it out. Editable marks are a button that opens the cell editor; exam and read-only marks are plain text. */
  import { t } from "#lib/i18n";
  import type { GradeItemRecord } from "#lib/db/schema";
  import type { CellDescription } from "#lib/gradebook/gradebookView";

  interface Props {
    item: GradeItemRecord;
    sid: string;
    studentName: string;
    cell: CellDescription;
    missing: boolean;
    readonly: boolean;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    /** Phone chips: no minimum width, so a chip stays narrow. */
    dense?: boolean;
  }

  let { item, sid, studentName, cell, missing, readonly, onCell, dense = false }: Props = $props();

  /** The cell's tooltip: why it does not count yet, else the points beneath the grade. */
  function plainTitle(): string | undefined {
    if (cell.aiOpen) return $t("gradebook.table.aiOpen");
    if (cell.conflict) return $t("gradebook.table.examConflict");
    return cell.provisional ? $t("gradebook.table.provisional") : cell.sub;
  }

  /** The editable cell's tooltip: unconfirmed agent mark first, then note/plan, else the missing hint. */
  function buttonTitle(): string | undefined {
    if (cell.aiOpen) return [$t("gradebook.table.aiOpen"), cell.tip].filter(Boolean).join(" · ");
    if (cell.tip) return cell.tip;
    return missing ? $t("gradebook.table.missing") : undefined;
  }

  /** The badge behind the grade; nothing on an empty cell. */
  let badge = $derived(cell.text ? "inline-block rounded-md border border-line/60 bg-surface-raised px-1 shadow-xs" : "");
  const sub = "block text-[10px] leading-tight text-muted";

  let label = $derived(
    $t("gradebook.table.cellLabel", { student: studentName, item: item.title ?? "" }) +
      (cell.changed ? `, ${$t("gradebook.table.changedLabel")}` : "") +
      (cell.sub ? ` (${$t("gradebook.table.pointsOf", { points: cell.sub })})` : "") +
      (cell.aiOpen ? ` (${$t("gradebook.table.aiOpen")})` : "") +
      (missing ? `, ${$t("gradebook.table.missing")}` : "")
  );
</script>

{#if item.type === "exam" || readonly}
  <span class="relative block">
    <span class="{badge} {cell.provisional || cell.aiOpen ? 'text-muted italic' : ''} {cell.conflict ? 'text-warning-fg' : ''}" title={plainTitle()}>{cell.text}</span>{#if cell.changed}<span aria-hidden="true" class="text-warning-fg" title={$t("gradebook.table.changedLabel")}> ≠</span>{/if}{#if cell.sub}<span class={sub}>{cell.sub}</span>{/if}{#if missing}<span class="sr-only">{$t("gradebook.table.missing")}</span>{/if}
  </span>
{:else}
  <button
    type="button"
    class="relative w-full cursor-pointer rounded-md border-0 bg-transparent tabular-nums hover:bg-surface-inset/70 {dense ? 'min-h-8 pointer-coarse:min-h-11' : 'min-h-8 min-w-9 pointer-coarse:min-h-11'}"
    title={buttonTitle()}
    aria-label={label}
    data-cell="{item.id}|{sid}"
    onclick={(e) => onCell(item, sid, e.currentTarget)}
    ><span class="leading-tight {badge} {cell.aiOpen ? 'text-muted italic' : ''}">{cell.text}{#if cell.note}<sup aria-hidden="true">*</sup>{/if}</span>{#if cell.changed}<span aria-hidden="true" class="text-warning-fg" title={$t("gradebook.table.changedLabel")}> ≠</span>{/if}{#if cell.sub}<span class={sub}>{cell.sub}</span>{/if}</button
  >
{/if}
