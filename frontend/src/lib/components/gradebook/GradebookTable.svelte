<script lang="ts">
  /** The course's grade table (issue #375): students down, graded items across grouped by category, each category's average, the overall average and the term's final grade. A tap on a cell edits it in place (`GradeCellEditor`); a tap on a header opens the item's settings, or a sheet use's page. Points columns show the grade with the points beneath. */
  import { t } from "#lib/i18n";
  import { faClipboardList, faGear } from "@fortawesome/free-solid-svg-icons";
  import { Icon, TableScroller } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import { isActive } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { itemAverage, studentAverages, type ValueOf } from "#lib/gradebook/averages";
  import type { ExamGrades } from "#lib/gradebook/examGrades";
  import { entryValue, formatAverage, formatEntry, formatGrade, gradeStep, itemScale } from "#lib/gradebook/scales";
  import { itemCategory, itemTerm } from "#lib/gradebook/schemes";
  import { compareText } from "#lib/utils/listSort";
  import { fmt } from "#lib/utils/format";
  import { planRows, slotOf } from "#lib/gradebook/sheetPlan";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    entries: readonly GradeEntryRecord[];
    examGrades: ReadonlyMap<string, ExamGrades>;
    valueOf: ValueOf;
    /** A term id, or "year" for every term together. */
    scope: string;
    /** The final-grade item of the shown term, when one is shown. */
    finalItem?: GradeItemRecord;
    readonly?: boolean;
    /** A tap on a grade cell, with the cell to anchor the popover at. */
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    onItem: (item: GradeItemRecord) => void;
  }

  let { scheme, items, members, entries, examGrades, valueOf, scope, finalItem = undefined, readonly = false, onCell, onItem }: Props = $props();

  /** Items of the scope per category, by date. */
  let columns = $derived(
    scheme.categories.map((cat) => ({
      cat,
      items: items
        .filter((i) => i.type !== "final" && itemCategory(i, scheme) === cat.id && (scope === "year" || itemTerm(i, scheme) === scope))
        .sort((a, b) => compareText(a.date ?? "", b.date ?? "") || compareText(a.title ?? "", b.title ?? "")),
    }))
  );
  let ids = $derived(members.filter((m) => isActive(m.enrolment)).map((m) => m.student.id));
  let entryMap = $derived(new Map(entries.map((e) => [`${e.itemId}|${e.studentId}`, e])));
  const formatValue = (v: number) => (scheme.scale === "grades" ? formatGrade(v) : String(Math.round(v * 100) / 100));

  /** A points column shows its grade, the points go beneath; without a grade (no maximum) only the points. */
  function markText(entry: GradeEntryRecord, item: GradeItemRecord): { text: string; sub?: string } {
    const shown = formatEntry(entry, item, scheme);
    if (itemScale(item, scheme) !== "raw") return { text: shown };
    const grade = entryValue(entry, item, scheme);
    return grade === null ? { text: shown } : { text: formatValue(grade), sub: shown };
  }

  function cellText(item: GradeItemRecord, sid: string): { text: string; sub?: string; provisional?: boolean; note?: string; tip?: string } {
    if (item.type === "exam" && item.examId) {
      const g = examGrades.get(item.examId)?.byStudent.get(sid);
      return g ? { text: g.label, provisional: g.provisional } : { text: "" };
    }
    const entry = entryMap.get(`${item.id}|${sid}`);
    const tip = [entry?.note, slotNote(item, sid)].filter(Boolean).join(" · ") || undefined;
    return entry ? { ...markText(entry, item), note: entry.note, tip } : { text: "", tip };
  }

  /** A presentation's plan per sheet use (issue #387), for the cell tip: the student's day and topic. */
  let plans = $derived(new Map(items.filter((i) => i.schedule).map((i) => [i.id, planRows({ teams: i.teams ?? [], schedule: i.schedule ?? [] }, ids)])));
  function slotNote(item: GradeItemRecord, sid: string): string | undefined {
    const slot = slotOf(plans.get(item.id) ?? [], sid)?.slot;
    if (!slot) return undefined;
    return [slot.date && $fmt.date(slot.date), slot.topic].filter(Boolean).join(", ") || undefined;
  }

  const shortDate = (date?: string) => (date ? new Date(date).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : "");
  const metaOf = (item: GradeItemRecord) => shortDate(item.date) + (item.weight !== undefined && item.weight !== 1 ? " · ×" + String(item.weight) : "");
  const stepColor = (v: number | null) => (v === null ? "" : `border-s-4`);
  const stepStyle = (v: number | null) => (v === null ? "" : `border-inline-start-color: var(--color-grade-${gradeStep(v, scheme.scale)})`);
</script>

<TableScroller>
  <table class="data-table data-table-compact data-table-hover">
    <thead>
      <tr>
        <th rowspan="2" class="sticky start-0 z-1 bg-surface-raised">{$t("gradebook.table.student")}</th>
        {#each columns as col (col.cat.id)}
          <th colspan={col.items.length + 1} class="text-center">{col.cat.name} <span class="font-normal text-muted">({col.cat.weight})</span></th>
        {/each}
        <th rowspan="2" class="text-center">{$t("gradebook.table.overall")}</th>
        {#if finalItem}<th rowspan="2" class="text-center">{$t("gradebook.table.final")}</th>{/if}
      </tr>
      <tr>
        {#each columns as col (col.cat.id)}
          {#each col.items as item (item.id)}
            <th class="min-w-14 text-center font-normal">
              {#if item.rubric || !readonly}
                {@const tip = $t(item.rubric ? "gradebook.table.openUse" : "gradebook.table.openItem", { item: item.title ?? "" })}
                <button type="button" class="group cursor-pointer border-0 bg-transparent p-0 text-start text-sm text-accent" title={tip} aria-label={tip} onclick={() => onItem(item)}>
                  <span class="flex max-w-32 items-center gap-1 {item.excluded ? 'line-through' : ''}"
                    ><Icon icon={item.rubric ? faClipboardList : faGear} class="shrink-0 text-xs" /><span class="truncate group-hover:underline">{item.title}</span></span
                  >
                  <span class="block text-xs text-muted">{metaOf(item)}</span>
                </button>
              {:else}
                <span class="block max-w-28 truncate text-sm {item.excluded ? 'line-through' : ''}" title={item.title}>{item.title}</span>
                <span class="block text-xs text-muted">{metaOf(item)}</span>
              {/if}
            </th>
          {/each}
          <th class="text-center text-sm">{$t("gradebook.table.average")}</th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each members as m (m.student.id)}
        {@const sid = m.student.id}
        {@const avg = studentAverages(scheme, items, sid, valueOf, scope)}
        {@const left = !isActive(m.enrolment)}
        <tr class={left ? "text-muted" : ""}>
          <th scope="row" class="sticky start-0 z-1 bg-surface-raised text-start font-medium whitespace-nowrap">
            {m.student.studentName}{#if left}<span class="ms-1 text-xs">{$t("gradebook.table.left")}</span>{/if}
          </th>
          {#each columns as col (col.cat.id)}
            {#each col.items as item (item.id)}
              {@const cell = cellText(item, sid)}
              <td class="text-center tabular-nums">
                {#if item.type === "exam" || readonly}
                  <span class={cell.provisional ? "text-muted italic" : ""} title={cell.provisional ? $t("gradebook.table.provisional") : cell.sub}>{cell.text}</span>{#if cell.sub}<span class="block text-xs leading-tight text-muted">{cell.sub}</span>{/if}
                {:else}
                  <button
                    type="button"
                    class="min-h-8 w-full min-w-10 cursor-pointer rounded-md border-0 bg-transparent tabular-nums hover:bg-surface-inset pointer-coarse:min-h-11"
                    title={cell.tip}
                    aria-label={$t("gradebook.table.cellLabel", { student: m.student.studentName ?? "", item: item.title ?? "" }) + (cell.sub ? ` (${$t("gradebook.table.pointsOf", { points: cell.sub })})` : "")}
                    data-cell="{item.id}|{sid}"
                    onclick={(e) => onCell(item, sid, e.currentTarget)}
                    ><span class="leading-tight">{cell.text}{#if cell.note}<sup aria-hidden="true">*</sup>{/if}</span>{#if cell.sub}<span class="block text-xs leading-tight text-muted">{cell.sub}</span>{/if}</button
                  >
                {/if}
              </td>
            {/each}
            {@const c = avg.categories.get(col.cat.id) ?? null}
            <td class="text-center font-semibold tabular-nums {stepColor(c)}" style={stepStyle(c)}>{c === null ? "" : formatAverage(c)}</td>
          {/each}
          <td class="text-center font-bold tabular-nums {stepColor(avg.overall)}" style={stepStyle(avg.overall)}>{avg.overall === null ? "" : formatAverage(avg.overall)}</td>
          {#if finalItem}
            {@const fin = entryMap.get(`${finalItem.id}|${sid}`)}
            <td class="text-center">
              <button
                type="button"
                class="min-h-8 w-full min-w-10 cursor-pointer rounded-md border-0 bg-transparent font-bold tabular-nums hover:bg-surface-inset disabled:cursor-default pointer-coarse:min-h-11"
                disabled={readonly}
                aria-label={$t("gradebook.table.finalLabel", { student: m.student.studentName ?? "" })}
                data-cell="{finalItem.id}|{sid}"
                onclick={(e) => finalItem && onCell(finalItem, sid, e.currentTarget)}>{fin ? formatEntry(fin, finalItem, scheme) : ""}</button
              >
            </td>
          {/if}
        </tr>
      {/each}
    </tbody>
    <tfoot>
      <tr>
        <th scope="row" class="sticky start-0 z-1 bg-surface-raised text-start">{$t("gradebook.table.classAverage")}</th>
        {#each columns as col (col.cat.id)}
          {#each col.items as item (item.id)}
            {@const a = itemAverage(item.id, ids, valueOf)}
            <td class="text-center text-sm text-muted tabular-nums">{a === null ? "" : formatValue(a)}</td>
          {/each}
          <td></td>
        {/each}
        <td></td>
        {#if finalItem}<td></td>{/if}
      </tr>
    </tfoot>
  </table>
</TableScroller>
