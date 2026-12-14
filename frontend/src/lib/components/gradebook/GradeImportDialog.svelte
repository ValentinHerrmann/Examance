<script lang="ts">
  /** Grades from a list (issue #375, docs/dev/gradebook.md): a pasted or uploaded list, CSV or Mebis grading worksheet; every grade column becomes a graded work (from an item's class list the first one fills that item), shown in a preview before anything is written, undone as a whole. */
  import { faCheck } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Field, Modal, Select, Switch, TextInput } from "#lib/components/ui";
  import ClassListFile from "#lib/components/lms/ClassListFile.svelte";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeItemType, GradingScheme } from "#lib/db/schema";
  import { newGradeItem } from "#lib/gradebook/sheetUse";
  import { marksToWrite, matchRows, parseGradeTable, planColumn, type GradeTable, type PlannedCell } from "#lib/gradebook/gradeImport";
  import type { MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";
  import { formatEntry } from "#lib/gradebook/scales";
  import { ITEM_TYPES } from "#lib/gradebook/schemes";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** The course's first school year (`courseStartYear`), so dates find their term in a course over several years. */
    startYear?: number | null;
    /** Everyone who may get a grade, in class-list order. */
    members: readonly CourseMember[];
    writer: MarkWriter;
    /** Written: the items that got grades, one undo for all, and how many grades. */
    onDone: (items: GradeItemRecord[], undo: Undo, count: number) => void;
  }

  let { courseId, scheme, startYear = null, members, writer, onDone }: Props = $props();

  let isOpen = $state(false);
  let target = $state.raw<GradeItemRecord | null>(null);
  let table = $state.raw<GradeTable | null>(null);
  let source = $state("");
  let readError = $state("");
  let picks = $state.raw<ReadonlyMap<number, string | null>>(new Map());
  let types = $state<(GradeItemType | "")[]>([]);
  let titles = $state<string[]>([]);
  let skipped = $state<boolean[]>([]);
  /** Columns already written by a failed run: kept so a retry neither duplicates items nor loses their undos. */
  let written = $state.raw(new Map<number, { item: GradeItemRecord; undo: Undo; count: number }>());
  /** The item a column created, reused on retry so a failed write never leaves two items. */
  let created = new Map<number, GradeItemRecord>();
  let overwrite = $state(false);
  let saving = $state(false);
  let error = $state("");

  /** Opens on the input step; with *into*, the list's first grade column fills that item. */
  export function open(into?: GradeItemRecord) {
    target = into ?? null;
    table = null;
    readError = "";
    error = "";
    written = new Map();
    created = new Map();
    isOpen = true;
  }

  /** Hands over the undo of columns a failed run did write, so closing never loses them. */
  function finish() {
    isOpen = false;
    const done = [...written.values()];
    const count = done.reduce((n, w) => n + w.count, 0);
    written = new Map();
    if (!done.length) return;
    onDone(done.map((w) => w.item), async () => {
      for (const w of [...done].reverse()) await w.undo(); // NOSONAR: undone in reverse order
    }, count);
  }

  function close() {
    if (saving) return;
    finish();
  }

  function received(text: string, from: string) {
    const maxNumber = target?.scale === "raw" ? Math.max(15, target.maxPoints ?? 0) : 15;
    const parsed = parseGradeTable(text, { symbols: scheme.symbols.map((s) => s.symbol), maxNumber });
    if (!parsed.columns.length || !parsed.rows.length) {
      readError = $t("gradebook.import.noGrades");
      return;
    }
    readError = "";
    source = from;
    picks = new Map();
    overwrite = false;
    types = parsed.columns.map(() => "");
    titles = [...parsed.columns];
    skipped = parsed.columns.map(() => false);
    written = new Map();
    created = new Map();
    table = parsed;
  }

  const nameOf = (id: string) => members.find((m) => m.student.id === id)?.student.studentName ?? "?";
  const isTarget = (i: number) => i === 0 && !!target;

  /** A placeholder item per new column: the plan only needs its scale (the course's) and that it has no grades yet. */
  const draft = (i: number): GradeItemRecord => ({ id: `import-${i}`, courseId, type: types[i] || "other", title: "", weight: 1 });
  const itemAt = (i: number): GradeItemRecord => (isTarget(i) ? target! : draft(i));

  let auto = $derived(table ? matchRows(table.rows, members) : []);
  let matches = $derived(table ? matchRows(table.rows, members, picks) : []);
  let plans = $derived(table ? table.columns.map((_, i) => planColumn(table!, i, matches, itemAt(i), scheme, writer.entries)) : []);
  let writes = $derived(plans.map((cells, i) => (skipped[i] || written.has(i) ? [] : marksToWrite(cells, overwrite))));
  let total = $derived(writes.reduce((n, w) => n + w.length, 0));
  let open_ = $derived(auto.filter((m) => !m.studentId));
  let conflicts = $derived(plans.flatMap((cells, i) => cells.filter((c) => c.status === "conflict").map((c) => ({ c, i }))));
  let invalid = $derived(plans.flatMap((cells) => cells.filter((c) => c.status === "invalid")));
  let missingType = $derived(writes.some((w, i) => w.length > 0 && !isTarget(i) && !types[i]));

  const count = (cells: PlannedCell[], status: PlannedCell["status"]) => cells.filter((c) => c.status === status).length;

  /** A headerless column is named after its type, numbered when another column has the same name. */
  function titleOf(i: number): string {
    const own = titles[i]?.trim();
    if (own) return own;
    const label = (j: number) => (types[j] ? translate(`gradebook.types.${types[j] as GradeItemType}`) : "");
    const same = titles.map((x, j) => (!x?.trim() && !isTarget(j) ? label(j) : null)).slice(0, i + 1).filter((x) => x === label(i)).length;
    return same > 1 ? `${label(i)} ${same}` : label(i);
  }

  /** Students another row holds: never offered again, so two rows cannot write to one student. */
  const heldElsewhere = (line: number) => new Set(matches.flatMap((x) => (x.row.line !== line && x.studentId ? [x.studentId] : [])));

  function pick(line: number, value: string) {
    picks = new Map([...picks, [line, value === "" ? null : value]]);
  }

  const entryText = (cell: PlannedCell, i: number) => (cell.current ? formatEntry(cell.current, itemAt(i), scheme) : "");
  const markText = (cell: PlannedCell, i: number) => (cell.mark ? formatEntry(cell.mark, itemAt(i), scheme) : cell.raw);

  async function apply() {
    saving = true;
    error = "";
    try {
      for (const [i, marks] of writes.entries()) {
        if (!marks.length) continue;
        const item = isTarget(i) ? target! : (created.get(i) ?? newGradeItem(courseId, types[i] as GradeItemType, titleOf(i), scheme, today(), startYear));
        created.set(i, item);
        const undo = await writer.importMarks(item, marks); // NOSONAR: one column after another, in the writer's queue
        if (!undo) throw new Error(writer.status.error);
        written = new Map(written).set(i, { item, undo, count: marks.length });
      }
      finish();
    } catch (err) {
      error = `${$t("gradebook.import.failed")} ${written.size ? $t("gradebook.import.partial") : ""} ${err instanceof Error ? err.message : ""}`.replace(/\s+/g, " ").trim();
    } finally {
      saving = false;
    }
  }
</script>

{#if isOpen}
  <Modal open title={$t("gradebook.import.title")} size="large" onClose={close} {error}>
    {#if !table}
      <div class="flex flex-col gap-4">
        <ClassListFile onText={received} texts={{ fileHint: $t("gradebook.import.fileHint") }} />
        <ClassListFile mode="paste" onText={received} texts={{ pasteLabel: $t("gradebook.import.pasteLabel"), pasteHint: $t("gradebook.import.pasteHint"), placeholder: $t("gradebook.import.placeholder") }} />
        {#if readError}<p class="m-0 text-sm text-danger-fg" role="alert">{readError}</p>{/if}
      </div>
    {:else}
      <div class="flex flex-col gap-4">
        <p class="m-0 text-sm text-muted">{source}</p>
        {#each table.columns as column, i (i)}
          <section class="flex flex-col gap-2 rounded-md border border-line p-3">
            {#if !isTarget(i)}<Switch bind:checked={skipped[i]} label={$t("gradebook.import.skipColumn")} />{/if}
            {#if isTarget(i)}
              <p class="m-0 font-semibold">{$t("gradebook.import.into", { title: target?.title ?? "" })}</p>
            {:else}
              <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
                <Field compact label={$t("gradebook.import.columnTitle")}>
                  {#snippet children({ id })}<TextInput {id} size="sm" bind:value={titles[i]} placeholder={titleOf(i) || $t("gradebook.import.column", { n: i + 1 })} />{/snippet}
                </Field>
                <Field compact label={$t("gradebook.import.columnType")}>
                  {#snippet children({ id })}
                    <Select {id} size="sm" bind:value={types[i]} invalid={!types[i] && writes[i].length > 0}>
                      <option value="">{$t("gradebook.import.chooseType")}</option>
                      {#each ITEM_TYPES as type (type)}<option value={type}>{$t(`gradebook.types.${type}`)}</option>{/each}
                    </Select>
                  {/snippet}
                </Field>
              </div>
            {/if}
            {#if column}<p class="m-0 text-xs text-muted">{$t("gradebook.import.column", { n: i + 1 })}: {column}</p>{/if}
            <p class="m-0 text-sm">{$t("gradebook.import.counts", { new: count(plans[i], "new"), conflict: count(plans[i], "conflict"), same: count(plans[i], "same"), invalid: count(plans[i], "invalid") })}</p>
          </section>
        {/each}

        {#if matches.some((m) => m.studentId)}
          <section class="flex flex-col gap-2">
            <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.matchedTitle")}</h3>
            <ul class="m-0 max-h-40 list-none overflow-auto p-0 text-sm">
              {#each matches.filter((m) => m.studentId) as m (m.row.line)}<li>{$t("gradebook.import.matchedPair", { row: m.row.name, student: nameOf(m.studentId!) })}</li>{/each}
            </ul>
          </section>
        {/if}

        {#if open_.length}
          <section class="flex flex-col gap-2">
            <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.unmatchedTitle")}</h3>
            <p class="m-0 text-sm text-muted">{$t("gradebook.import.unmatchedHint")}</p>
            <ul class="m-0 flex list-none flex-col gap-2 p-0">
              {#each open_ as m (m.row.line)}
                <li class="grid grid-cols-1 items-center gap-1 @md:grid-cols-2">
                  <span class="min-w-0 truncate">{m.row.number ? `${m.row.number}. ` : ""}{m.row.name}</span>
                  <Select size="sm" aria-label={m.row.name} value={picks.get(m.row.line) ?? ""} onchange={(e: Event) => pick(m.row.line, (e.currentTarget as HTMLSelectElement).value)}>
                    <option value="">{$t("gradebook.import.skip")}</option>
                    {#each members.filter((member) => !heldElsewhere(m.row.line).has(member.student.id)) as member (member.student.id)}<option value={member.student.id}>{member.student.studentName}</option>{/each}
                  </Select>
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if conflicts.length}
          <section class="flex flex-col gap-2">
            <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.conflictsTitle")}</h3>
            <ul class="m-0 max-h-40 list-none overflow-auto p-0 text-sm">
              {#each conflicts as { c, i } (`${i}|${c.studentId}`)}<li>{nameOf(c.studentId)}: {entryText(c, i)} → {markText(c, i)}</li>{/each}
            </ul>
            <Switch bind:checked={overwrite} label={$t("gradebook.import.overwrite")} />
          </section>
        {/if}

        {#if invalid.length}
          <section class="flex flex-col gap-2">
            <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.invalidTitle")}</h3>
            <ul class="m-0 max-h-40 list-none overflow-auto p-0 text-sm text-danger-fg">
              {#each invalid as c, k (k)}<li>{$t("gradebook.import.invalidCell", { name: nameOf(c.studentId), text: c.raw })}</li>{/each}
            </ul>
          </section>
        {/if}

        <div class="flex flex-wrap justify-end gap-2">
          <Button variant="text" severity="secondary" disabled={saving} onClick={() => (table = null)}>{$t("gradebook.import.back")}</Button>
          <Button icon={faCheck} loading={saving} disabled={saving || total === 0 || missingType} onClick={apply}>{$t("gradebook.import.apply", { count: total })}</Button>
        </div>
      </div>
    {/if}
  </Modal>
{/if}
