<script lang="ts">
  /** The course's grade table (issue #375): students down, graded items across grouped by category, each category's average, the overall average and the term's final grade. A tap on a cell edits it in place (`GradeCellEditor`); a header's title opens the column's details (`gradeItemDetail`), its pen the quick settings. Points columns show the grade with the points beneath. */
  import { t } from "#lib/i18n";
  import { faArrowRight, faCircleInfo } from "@fortawesome/free-solid-svg-icons";
  import { Button, Icon, Popover, TableScroller, actionIcons } from "#lib/components/ui";
  import { gradeItemDetail } from "#lib/gradebook/itemDetail";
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
  import { isUnconfirmedAgentEntry } from "#lib/gradebook/agentGrades";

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
    /** `itemId|studentId` of taken-over participation grades whose suggestion has moved on (issue #389). */
    changed?: ReadonlySet<string>;
    /** A tap on a grade cell, with the cell to anchor the popover at. */
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    /** The pen: quick settings in a dialog. */
    onEditItem: (item: GradeItemRecord) => void;
    courseId: string;
  }

  let { scheme, items, members, entries, examGrades, valueOf, scope, finalItem = undefined, readonly = false, changed = new Set<string>(), onCell, onEditItem, courseId }: Props = $props();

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

  function cellText(item: GradeItemRecord, sid: string): { text: string; sub?: string; provisional?: boolean; aiOpen?: boolean; note?: string; tip?: string; changed?: boolean } {
    if (item.type === "exam" && item.examId) {
      const g = examGrades.get(item.examId)?.byStudent.get(sid);
      return g ? { text: g.label, provisional: g.provisional } : { text: "" };
    }
    const entry = entryMap.get(`${item.id}|${sid}`);
    const tip = [entry?.note, slotNote(item, sid)].filter(Boolean).join(" · ") || undefined;
    return entry ? { ...markText(entry, item), aiOpen: isUnconfirmedAgentEntry(entry), note: entry.note, tip, changed: changed.has(`${item.id}|${sid}`) } : { text: "", tip };
  }

  /** The cell's tooltip: why it does not count yet, else the points beneath the grade. */
  function cellTitle(cell: { aiOpen?: boolean; provisional?: boolean; sub?: string }): string | undefined {
    if (cell.aiOpen) return $t("gradebook.table.aiOpen");
    return cell.provisional ? $t("gradebook.table.provisional") : cell.sub;
  }

  /** A presentation's plan per sheet use (issue #387), for the cell tip: the student's day and topic. */
  let plans = $derived(new Map(items.filter((i) => i.schedule).map((i) => [i.id, planRows({ teams: i.teams ?? [], schedule: i.schedule ?? [] }, ids)])));
  function slotNote(item: GradeItemRecord, sid: string): string | undefined {
    const slot = slotOf(plans.get(item.id) ?? [], sid)?.slot;
    if (!slot) return undefined;
    return [slot.date && $fmt.date(slot.date), slot.topic].filter(Boolean).join(", ") || undefined;
  }

  const cellLabel = (student: string, item: string, isChanged?: boolean) => $t("gradebook.table.cellLabel", { student, item }) + (isChanged ? `, ${$t("gradebook.table.changedLabel")}` : "");
  const shortDate = (date?: string) => (date ? new Date(date).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : "");
  /** The plain grade whose info popover is open, with where it was clicked. */
  let info = $state.raw<{ item: GradeItemRecord; at: { x: number; y: number } } | null>(null);
  function showInfo(item: GradeItemRecord, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    info = { item, at: { x: r.left, y: r.bottom } };
  }
  const titleClass = "group inline-flex max-w-32 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-sm font-medium text-accent underline decoration-dotted underline-offset-2 hover:decoration-solid";
  const metaOf = (item: GradeItemRecord) => shortDate(item.date) + (item.weight !== undefined && item.weight !== 1 ? " · ×" + String(item.weight) : "");
  /** Always the same 4px edge, transparent without an average, so the average columns line up. */
  const stepColor = () => "border-s-4";
  const stepStyle = (v: number | null) => "border-inline-start-color: " + (v === null ? "transparent" : `var(--color-grade-${gradeStep(v, scheme.scale)})`);
</script>

<TableScroller maxHeight="max-h-[75dvh]">
  <table class="data-table data-table-compact data-table-hover">
    <thead class="sticky top-0 z-2">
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
            {@const detail = gradeItemDetail(item, courseId)}
            <th class="min-w-14 text-center font-normal">
              <div class="flex items-center justify-center gap-0.5">
                {#if detail.kind === "page"}
                  {@const tip = $t(`gradebook.table.${detail.label}`, { item: item.title ?? "" })}
                  <a href={detail.href} class={titleClass} title={tip} aria-label={tip}
                    ><span class="truncate {item.excluded ? 'line-through' : ''}">{item.title}</span><Icon icon={faArrowRight} class="shrink-0 text-xs" /></a
                  >
                {:else}
                  {@const tip = $t("gradebook.table.aboutItem", { item: item.title ?? "" })}
                  <button type="button" class={titleClass} title={tip} aria-label={tip} onclick={(e) => showInfo(item, e.currentTarget)}
                    ><span class="truncate {item.excluded ? 'line-through' : ''}">{item.title}</span><Icon icon={faCircleInfo} class="shrink-0 text-xs" /></button
                  >
                {/if}
                {#if !readonly}
                  <Button size="sm" variant="text" iconOnly icon={actionIcons.edit} ariaLabel={$t("gradebook.table.edit", { item: item.title ?? "" })} title={$t("gradebook.table.edit", { item: item.title ?? "" })} onClick={() => onEditItem(item)} />
                {/if}
              </div>
              <span class="block text-xs text-muted">{metaOf(item)}</span>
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
          <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start font-medium whitespace-nowrap">
            <span class="block max-w-40 truncate" title={m.student.studentName}>{m.student.studentName}{#if left}<span class="ms-1 text-xs">{$t("gradebook.table.left")}</span>{/if}</span>
          </th>
          {#each columns as col (col.cat.id)}
            {#each col.items as item (item.id)}
              {@const cell = cellText(item, sid)}
              <td class="text-center tabular-nums">
                {#if item.type === "exam" || readonly}
                  <span class={cell.provisional || cell.aiOpen ? "text-muted italic" : ""} title={cellTitle(cell)}>{cell.text}</span>{#if cell.changed}<span aria-hidden="true" class="text-warning-fg" title={$t("gradebook.table.changedLabel")}> ≠</span>{/if}{#if cell.sub}<span class="block text-xs leading-tight text-muted">{cell.sub}</span>{/if}
                {:else}
                  <button
                    type="button"
                    class="min-h-8 w-full min-w-10 cursor-pointer rounded-md border-0 bg-transparent tabular-nums hover:bg-surface-inset pointer-coarse:min-h-11"
                    title={cell.aiOpen ? [$t("gradebook.table.aiOpen"), cell.tip].filter(Boolean).join(" · ") : cell.tip}
                    aria-label={cellLabel(m.student.studentName ?? "", item.title ?? "", cell.changed) + (cell.sub ? ` (${$t("gradebook.table.pointsOf", { points: cell.sub })})` : "") + (cell.aiOpen ? ` (${$t("gradebook.table.aiOpen")})` : "")}
                    data-cell="{item.id}|{sid}"
                    onclick={(e) => onCell(item, sid, e.currentTarget)}
                    ><span class="leading-tight {cell.aiOpen ? 'text-muted italic' : ''}">{cell.text}{#if cell.note}<sup aria-hidden="true">*</sup>{/if}</span>{#if cell.changed}<span aria-hidden="true" class="text-warning-fg" title={$t("gradebook.table.changedLabel")}> ≠</span>{/if}{#if cell.sub}<span class="block text-xs leading-tight text-muted">{cell.sub}</span>{/if}</button
                  >
                {/if}
              </td>
            {/each}
            {@const c = avg.categories.get(col.cat.id) ?? null}
            <td class="text-center font-semibold tabular-nums {stepColor()}" style={stepStyle(c)}>{c === null ? "" : formatAverage(c)}</td>
          {/each}
          <td class="text-center font-bold tabular-nums {stepColor()}" style={stepStyle(avg.overall)}>{avg.overall === null ? "" : formatAverage(avg.overall)}</td>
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
        <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start">{$t("gradebook.table.classAverage")}</th>
        {#each columns as col (col.cat.id)}
          {#each col.items as item (item.id)}
            {@const a = itemAverage(item.id, ids, valueOf)}
            <td class="text-center text-sm text-muted tabular-nums">{a === null ? "" : formatValue(a)}</td>
          {/each}
          <td class="border-s-4 border-transparent"></td>
        {/each}
        <td class="border-s-4 border-transparent"></td>
        {#if finalItem}<td></td>{/if}
      </tr>
    </tfoot>
  </table>
</TableScroller>

<Popover open={!!info} anchorPoint={info?.at ?? null} onClose={() => (info = null)} panelClass="w-max max-w-[min(22rem,calc(100vw-1rem))] p-3">
  {#if info}
    {@const item = info.item}
    <p class="m-0 mb-1 text-sm font-semibold">{item.title}</p>
    <p class="m-0 text-sm text-muted">{$t("gradebook.table.plainInfo")}</p>
    {#if !readonly}
      <div class="mt-2 flex justify-end">
        <Button size="sm" variant="outlined" icon={actionIcons.edit} onClick={() => { info = null; onEditItem(item); }}>{$t("common.edit")}</Button>
      </div>
    {/if}
  {/if}
</Popover>
