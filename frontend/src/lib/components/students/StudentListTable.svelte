<script lang="ts">
  /** The class-list table of an exam's Students page and of a course (issue #374): number, name, LMS ids, e-mail, needs, then the caller's columns and row buttons. Exam-only values carry the badge and a ↺ (`onResetOverride`). */
  import type { Snippet } from "svelte";
  import { faArrowDown, faArrowUp, faPen } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Checkbox, TableScroller } from "#lib/components/ui";
  import OverrideReset from "#lib/components/courses/OverrideReset.svelte";
  import type { StudentRecord } from "#lib/db/schema";
  import { SYNC_FIELD_LABELS, type SyncField } from "#lib/courses/examOverrides";
  import { extensionLabel } from "#lib/students/timeExtension";
  import type { Selection } from "#lib/utils/selection.svelte";
  import { artemisIdOf, formatStudentName, mebisIdOf } from "#lib/utils/studentQr";

  interface Props {
    /** The rows in list order, keyed by `pseudonymHmac`. */
    rows: readonly StudentRecord[];
    /** The printed number of a row (the class-list numbering). */
    positionOf: (row: StudentRecord, index: number) => number;
    /** Row selection by `pseudonymHmac`; without it the table is read-only (no boxes, no move or edit). */
    selection?: Selection;
    /** Show the student number column (exams). */
    studentNumber?: boolean;
    /** The class-list columns (Mebis, Artemis, needs); off for the manual-grading roster. */
    lmsColumns?: boolean;
    busy?: boolean;
    onMove?: (row: StudentRecord, direction: "up" | "down") => void;
    onEdit?: (row: StudentRecord) => void;
    /** Takes the course value of exam-only fields again (the ↺ beside a changed value). */
    onResetOverride?: (row: StudentRecord, fields: SyncField[]) => void;
    rowClass?: (row: StudentRecord) => string;
    /** Header cells and row cells of the caller's own columns, after the shared ones. */
    extraHead?: Snippet;
    extraCells?: Snippet<[StudentRecord]>;
    /** Row buttons after move and edit. */
    rowActions?: Snippet<[StudentRecord]>;
  }

  let { rows, positionOf, selection, studentNumber = false, lmsColumns = true, busy = false, onMove, onEdit, onResetOverride, rowClass, extraHead, extraCells, rowActions }: Props = $props();

  let ids = $derived(rows.map((r) => r.pseudonymHmac));
  let allChosen = $derived(!!selection && rows.length > 0 && ids.every((id) => selection.has(id)));
  const examOnlyTip = (row: StudentRecord) => $t("courses.examOnlyTip", { fields: (row.examOverrides ?? []).map((f) => $t(SYNC_FIELD_LABELS[f as SyncField] ?? "courses.sync.fieldLink")).join(" · ") });
</script>

<TableScroller>
  <table class="data-table data-table-compact data-table-sticky data-table-hover">
    <thead>
      <tr>
        {#if selection}
          <th class="w-8"><Checkbox checked={allChosen} onChange={(on) => (on ? selection.set(ids) : selection.clear())} aria-label={$t("lms.students.selectAll")} /></th>
        {/if}
        <th>{$t("grading.manual.roster.colNum")}</th>
        <th>{$t("lms.students.colName")}</th>
        {#if studentNumber}<th class="w-px whitespace-normal">{$t("lms.students.colNumberShort")}</th>{/if}
        {#if lmsColumns}
          <th class="w-px whitespace-normal">{$t("lms.students.colMebisId")}</th>
          <th class="w-px whitespace-normal">{$t("lms.students.colArtemisId")}</th>
        {/if}
        <th>{$t("grading.manual.roster.colEmail")}</th>
        {#if lmsColumns}<th class="w-px whitespace-normal">{$t("lms.students.colNeeds")}</th>{/if}
        {#if extraHead}{@render extraHead()}{/if}
        <th class="w-px"><span class="sr-only">{$t("grading.manual.roster.colActions")}</span></th>
      </tr>
    </thead>
    <tbody>
      {#each rows as row, i (row.pseudonymHmac)}
        <tr class={rowClass?.(row) ?? ""}>
          {#if selection}
            <td><Checkbox checked={selection.has(row.pseudonymHmac)} onChange={(on) => selection.toggle(row.pseudonymHmac, on)} aria-label={row.studentName || row.fallbackCode || ""} /></td>
          {/if}
          <td class="whitespace-nowrap tabular-nums">{positionOf(row, i)}{#if onResetOverride}<OverrideReset {row} fields={["classPosition"]} onReset={onResetOverride} />{/if}</td>
          <td>
            <strong class="whitespace-nowrap">{formatStudentName(row.studentName) || $t("grading.manual.roster.unnamed")}</strong>{#if onResetOverride}<OverrideReset {row} fields={["studentName"]} onReset={onResetOverride} />{/if}
            {#if row.rosterStudentId && row.examOverrides?.length}
              <Badge class="ml-1" severity="info" size="xs" title={examOnlyTip(row)}>{$t("courses.examOnly")}</Badge>
            {/if}
          </td>
          {#if studentNumber}
            <td class="whitespace-nowrap tabular-nums">{row.studentNumber || "-"}{#if onResetOverride}<OverrideReset {row} fields={["studentNumber"]} onReset={onResetOverride} />{/if}</td>
          {/if}
          {#if lmsColumns}
            <td class="whitespace-nowrap tabular-nums">{mebisIdOf(row) ?? "-"}{#if onResetOverride}<OverrideReset {row} fields={["mebisId"]} onReset={onResetOverride} />{/if}</td>
            <td class="whitespace-nowrap tabular-nums">{artemisIdOf(row) ?? "-"}{#if onResetOverride}<OverrideReset {row} fields={["artemisId"]} onReset={onResetOverride} />{/if}</td>
          {/if}
          <td class="whitespace-nowrap">{row.email || "-"}{#if onResetOverride}<OverrideReset {row} fields={["email"]} onReset={onResetOverride} />{/if}</td>
          {#if lmsColumns}
          <td class="whitespace-nowrap tabular-nums">
            {row.timeExtension ? extensionLabel(row.timeExtension) : "-"}{#if row.largePrint}<Badge class="ml-1" severity="secondary" size="xs">A3</Badge>{/if}{#if onResetOverride}<OverrideReset {row} fields={["timeExtension", "largePrint"]} onReset={onResetOverride} />{/if}
          </td>
          {/if}
          {#if extraCells}{@render extraCells(row)}{/if}
          <td class="whitespace-nowrap">
            <div class="flex gap-0.5">
              {#if selection && onMove}
                <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowUp} disabled={busy || i === 0} ariaLabel={$t("lms.students.order.moveUp")} title={$t("lms.students.order.moveUp")} onClick={() => onMove(row, "up")} />
                <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowDown} disabled={busy || i === rows.length - 1} ariaLabel={$t("lms.students.order.moveDown")} title={$t("lms.students.order.moveDown")} onClick={() => onMove(row, "down")} />
              {/if}
              {#if selection && onEdit}
                <!-- The same dialog as the bulk edit, so one row gets the same fields and warnings. -->
                <Button size="sm" variant="text" severity="secondary" iconOnly icon={faPen} ariaLabel={$t("common.edit")} title={$t("common.edit")} onClick={() => onEdit(row)} />
              {/if}
              {#if rowActions}{@render rowActions(row)}{/if}
            </div>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</TableScroller>
