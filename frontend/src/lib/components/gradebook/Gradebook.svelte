<script lang="ts">
  /** The course's grades over the whole year (issue #375, docs/dev/gradebook.md "Visualisation"): one row model (`gradebookView.ts`) and one sort, shown as the table from md up and as cards on phones; only one of them is mounted. The legend sits at the table's bottom inside its scroll box, after the cards on phones. */
  import { t } from "#lib/i18n";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import type { ExamGrades } from "#lib/gradebook/examGrades";
  import { buildView, nextSort, sortedRows, type GradebookSort } from "#lib/gradebook/gradebookView";
  import { isPhone } from "#lib/stores/viewport";
  import { fmt } from "#lib/utils/format";
  import GradebookCards from "./GradebookCards.svelte";
  import GradebookTable from "./GradebookTable.svelte";

  interface Props {
    scheme: GradingScheme;
    /** The course's first school year (`courseStartYear`), so dates find their term in a course over several years. */
    startYear?: number | null;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    entries: readonly GradeEntryRecord[];
    examGrades: ReadonlyMap<string, ExamGrades>;
    valueOf: ValueOf;
    /** The report-grade item per term id. */
    finals: ReadonlyMap<string, GradeItemRecord>;
    readonly?: boolean;
    /** `itemId|studentId` of taken-over participation grades whose suggestion has moved on (issue #389). */
    changed?: ReadonlySet<string>;
    /** A tap on a grade cell, with the cell to anchor the popover at. */
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    /** The pen: quick settings in a dialog. */
    onEditItem: (item: GradeItemRecord) => void;
    /** A tap on a student's name: their overview over the year. */
    onStudent?: (studentId: string) => void;
    courseId: string;
  }

  let { scheme, startYear = null, items, members, entries, examGrades, valueOf, finals, readonly = false, changed = new Set<string>(), onCell, onEditItem, onStudent = undefined, courseId }: Props = $props();

  let view = $derived(buildView({ scheme, items, members, entries, examGrades, valueOf, changed, formatDate: (d) => $fmt.date(d), startYear }));
  /** Sorting: best first, worst first, then the class order again; never remembered. */
  let sort = $state.raw<GradebookSort>(null);
  let rows = $derived(sortedRows(view.rows, sort, scheme, valueOf));
  /** Ascending values are the better ones on grades and names, the worse ones on points. */
  function directionOf(key: string): "asc" | "desc" | null {
    if (sort?.key !== key) return null;
    const ascIsBest = key === "name" || scheme.scale === "grades";
    return (sort.dir === "best") === ascIsBest ? "asc" : "desc";
  }
</script>

{#if $isPhone}
  <GradebookCards {scheme} {items} {view} {rows} {valueOf} {finals} {readonly} {courseId} {sort} onSortChange={(next) => (sort = next)} {onCell} {onEditItem} {onStudent} />
  <p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.legend")}</p>
{:else}
  <GradebookTable {scheme} {items} {view} {rows} {valueOf} {finals} {readonly} {courseId} {directionOf} onSort={(key) => (sort = nextSort(sort, key))} {onCell} {onEditItem} {onStudent} legend={$t("gradebook.legend")} />
{/if}
