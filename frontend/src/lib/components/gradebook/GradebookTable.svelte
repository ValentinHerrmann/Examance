<script lang="ts">
  /** The course's grade table (issue #375): students down, graded items across grouped by category, each category's average, the overall average and the term's final grade. A tap on a cell edits it in place (`GradeCellEditor`); a header's title opens the column's details (`gradeItemDetail`), its pen the quick settings. Points columns show the grade with the points beneath. */
  import { t } from "#lib/i18n";
  import { faArrowRight, faCircleInfo, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Button, Icon, Popover, TableScroller, actionIcons } from "#lib/components/ui";
  import { gradeItemDetail } from "#lib/gradebook/itemDetail";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import { isActive } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { studentAverages, type ValueOf } from "#lib/gradebook/averages";
  import { atRisk, classSeries, mostlyFilled, sortRows, studentSeries, type SortDirection } from "#lib/gradebook/insights";
  import SortHeaderCell from "#lib/components/scanning/SortHeaderCell.svelte";
  import GradebookRowSummary from "./GradebookRowSummary.svelte";
  import GradebookFooter from "./GradebookFooter.svelte";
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
    /** A tap on a student's name: their overview over the year. */
    onStudent?: (studentId: string) => void;
    courseId: string;
  }

  let { scheme, items, members, entries, examGrades, valueOf, scope, finalItem = undefined, readonly = false, changed = new Set<string>(), onCell, onEditItem, onStudent = undefined, courseId }: Props = $props();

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
  /** In the whole-year scope every term's average gets its own column. */
  let terms = $derived(scope === "year" ? scheme.terms : []);
  let rows = $derived(
    members.map((m) => ({
      m,
      sid: m.student.id,
      left: !isActive(m.enrolment),
      avg: studentAverages(scheme, items, m.student.id, valueOf, scope),
      terms: new Map(terms.map((term) => [term.id, studentAverages(scheme, items, m.student.id, valueOf, term.id).overall])),
    }))
  );
  type Row = (typeof rows)[number];
  let classMeans = $derived(new Map(classSeries(scheme, items, ids, valueOf, scope).map((p) => [p.item.id, p.mean])));
  let classOverall = $derived.by(() => {
    const values = rows.filter((r) => !r.left && r.avg.overall !== null).map((r) => r.avg.overall as number);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  });
  /** Items most of the class has a value on: an empty cell there is marked as missing. */
  let filled = $derived(new Set(columns.flatMap((c) => c.items).filter((i) => mostlyFilled(i.id, ids, valueOf)).map((i) => i.id)));

  /** Sorting: best first, worst first, then the class order again; never remembered. */
  let sort = $state<{ key: string; dir: SortDirection } | null>(null);
  function toggleSort(key: string) {
    if (sort?.key !== key) sort = { key, dir: "best" };
    else sort = sort.dir === "best" ? { key, dir: "worst" } : null;
  }
  /** Ascending values are the better ones on grades and names, the worse ones on points. */
  function directionOf(key: string): "asc" | "desc" | null {
    if (sort?.key !== key) return null;
    const ascIsBest = key === "name" || scheme.scale === "grades";
    return (sort.dir === "best") === ascIsBest ? "asc" : "desc";
  }
  function keyValue(row: Row, key: string): number | null {
    const [kind, id] = key.split(":");
    if (kind === "item") return valueOf(id, row.sid);
    if (kind === "cat") return row.avg.categories.get(id) ?? null;
    if (kind === "term") return row.terms.get(id) ?? null;
    return row.avg.overall;
  }
  let shown = $derived.by(() => {
    const s = sort;
    if (!s) return rows;
    if (s.key === "name") return [...rows].sort((a, b) => Number(a.left) - Number(b.left) || (s.dir === "best" ? 1 : -1) * compareText(a.m.student.studentName ?? "", b.m.student.studentName ?? ""));
    return sortRows(rows, (r) => keyValue(r, s.key), (r) => r.left, s.dir, scheme.scale);
  });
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

  /** The editable cell's tooltip: unconfirmed agent mark first, then note/plan, else the missing hint. */
  function buttonTitle(cell: { aiOpen?: boolean; tip?: string }, missing: boolean): string | undefined {
    if (cell.aiOpen) return [$t("gradebook.table.aiOpen"), cell.tip].filter(Boolean).join(" · ");
    if (cell.tip) return cell.tip;
    return missing ? $t("gradebook.table.missing") : undefined;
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
  const stepStyle = (v: number | null) => "border-inline-start-color: " + (v === null ? "transparent" : `var(--color-grade-${gradeStep(v, scheme.scale)})`) + "; " + tint(v);
  /** A soft background in the grade colour; none without a counting value (provisional, note-only). */
  const tint = (v: number | null) => (v === null ? "" : `background-color: color-mix(in oklab, var(--color-grade-${gradeStep(v, scheme.scale)}) 22%, transparent)`);
  const hatch = "bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_1px,transparent_1px_6px)]";
</script>

<TableScroller maxHeight="max-h-[75dvh]">
  <table class="data-table data-table-compact data-table-hover">
    <thead class="sticky top-0 z-2">
      <tr>
        <SortHeaderCell label={$t("gradebook.table.student")} rowspan={2} class="sticky start-0 z-1 bg-surface-raised" direction={directionOf("name")} onToggle={() => toggleSort("name")} />
        {#each columns as col (col.cat.id)}
          <th colspan={col.items.length + 1} class="text-center">{col.cat.name} <span class="font-normal text-muted">({col.cat.weight})</span></th>
        {/each}
        {#each terms as term (term.id)}
          <SortHeaderCell label={term.name} rowspan={2} class="text-center" direction={directionOf(`term:${term.id}`)} onToggle={() => toggleSort(`term:${term.id}`)} />
        {/each}
        <SortHeaderCell label={$t("gradebook.table.overall")} rowspan={2} class="text-center" direction={directionOf("overall")} onToggle={() => toggleSort("overall")} />
        <th rowspan="2" class="text-center">{$t("gradebook.table.development")}</th>
        {#if finalItem}<th rowspan="2" class="text-center">{$t("gradebook.table.final")}</th>{/if}
      </tr>
      <tr>
        {#each columns as col (col.cat.id)}
          {#each col.items as item (item.id)}
            {@const detail = gradeItemDetail(item, courseId)}
            <SortHeaderCell label={item.title ?? ""} class="min-w-14 text-center font-normal" direction={directionOf(`item:${item.id}`)} onToggle={() => toggleSort(`item:${item.id}`)}>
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
            </SortHeaderCell>
          {/each}
          <SortHeaderCell label={`${$t("gradebook.table.average")} ${col.cat.name}`} class="text-center text-sm" direction={directionOf(`cat:${col.cat.id}`)} onToggle={() => toggleSort(`cat:${col.cat.id}`)}>{$t("gradebook.table.average")}</SortHeaderCell>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each shown as row (row.sid)}
        {@const { m, sid, avg, left } = row}
        {@const risky = !left && atRisk(avg.overall, scheme)}
        {@const name = m.student.studentName ?? ""}
        <tr class={left ? "text-muted" : ""}>
          <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start font-medium whitespace-nowrap">
            <span class="flex max-w-44 items-center gap-1">
              {#if risky}<span class="shrink-0 text-danger-fg" title={$t("gradebook.table.atRisk")}><Icon icon={faTriangleExclamation} label={$t("gradebook.table.atRisk")} /></span>{/if}
              {#if onStudent}
                <button type="button" class="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-start font-[inherit] text-inherit underline decoration-dotted underline-offset-2 hover:text-accent hover:decoration-solid" title={$t("gradebook.table.openStudent", { student: name })} onclick={() => onStudent?.(sid)}>{name}</button>
              {:else}
                <span class="min-w-0 truncate" title={name}>{name}</span>
              {/if}
              {#if left}<span class="ms-1 text-xs">{$t("gradebook.table.left")}</span>{/if}
            </span>
          </th>
          {#each columns as col (col.cat.id)}
            {#each col.items as item (item.id)}
              {@const cell = cellText(item, sid)}
              {@const value = valueOf(item.id, sid)}
              {@const missing = !left && value === null && !cell.text && filled.has(item.id)}
              <td class="text-center tabular-nums {missing ? hatch : ''}" style={tint(value)}>
                {#if item.type === "exam" || readonly}
                  <span class={cell.provisional || cell.aiOpen ? "text-muted italic" : ""} title={cellTitle(cell)}>{cell.text}</span>{#if cell.changed}<span aria-hidden="true" class="text-warning-fg" title={$t("gradebook.table.changedLabel")}> ≠</span>{/if}{#if cell.sub}<span class="block text-xs leading-tight text-muted">{cell.sub}</span>{/if}{#if missing}<span class="sr-only">{$t("gradebook.table.missing")}</span>{/if}
                {:else}
                  <button
                    type="button"
                    class="min-h-8 w-full min-w-10 cursor-pointer rounded-md border-0 bg-transparent tabular-nums hover:bg-surface-inset pointer-coarse:min-h-11"
                    title={buttonTitle(cell, missing)}
                    aria-label={cellLabel(name, item.title ?? "", cell.changed) + (cell.sub ? ` (${$t("gradebook.table.pointsOf", { points: cell.sub })})` : "") + (cell.aiOpen ? ` (${$t("gradebook.table.aiOpen")})` : "") + (missing ? `, ${$t("gradebook.table.missing")}` : "")}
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
          <GradebookRowSummary
            {scheme}
            {sid}
            studentName={name}
            termAverages={terms.map((term) => row.terms.get(term.id) ?? null)}
            overall={avg.overall}
            {classOverall}
            {risky}
            series={studentSeries(scheme, items, sid, valueOf, scope)}
            {classMeans}
            {finalItem}
            final={finalItem ? entryMap.get(`${finalItem.id}|${sid}`) : undefined}
            {readonly}
            {onCell}
            {stepStyle}
            {formatValue}
          />
        </tr>
      {/each}
    </tbody>
    <GradebookFooter {scheme} {columns} {terms} rows={rows.filter((r) => !r.left)} {ids} {valueOf} {classOverall} hasFinal={!!finalItem} {formatValue} />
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
