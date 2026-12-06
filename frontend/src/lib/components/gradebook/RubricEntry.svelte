<script lang="ts">
  /** Grading with a criterion sheet (issue #387, docs/dev/criterion_sheets.md): the type's own entry flow, opened instead of `GradeEntry` for items made from a sheet. One student or one group at a time, every grade of the sheet together; each tap saves through the page's `MarkWriter` with Undo. */
  import { untrack } from "svelte";
  import { faChevronLeft, faChevronRight, faGear } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Field, FloatingNotice, Modal, SaveStatus, Select, TextInput, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme, RubricCell, RubricTeamMode } from "#lib/db/schema";
  import type { MarkWriter, RubricPatch, Undo } from "#lib/gradebook/markWriter.svelte";
  import { gradeOf, levelsOf, memberMayEdit, teamModes, teamValues } from "#lib/gradebook/rubrics";
  import { downloadRubricPdf } from "#lib/gradebook/rubricPrint";
  import { entryValue, formatAverage, formatEntry, itemScale, parseGradeInput } from "#lib/gradebook/scales";
  import { teamOf } from "#lib/gradebook/teams";
  import RubricRowInput from "./RubricRowInput.svelte";

  interface Props {
    scheme: GradingScheme;
    /** The items of one use of a sheet (same `rubricGroup`), in the sheet's order. */
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    writer: MarkWriter;
    studentId?: string;
    onSettings?: (item: GradeItemRecord) => void;
    onClose: () => void;
  }

  let { scheme, items, members, writer, studentId = undefined, onSettings = undefined, onClose }: Props = $props();

  type Target = { kind: "student" | "team"; id: string };
  let first = $derived(items[0]);
  let teams = $derived(first?.teams ?? []);
  let targets = $derived<Target[]>([...teams.map((x) => ({ kind: "team" as const, id: x.id })), ...members.map((m) => ({ kind: "student" as const, id: m.student.id }))]);
  const keyOf = (x: Target) => `${x.kind}:${x.id}`;
  let current = $state(untrack(() => (studentId ? `student:${studentId}` : keyOf(targets[0] ?? { kind: "student", id: "" }))));
  let index = $derived(targets.findIndex((x) => keyOf(x) === current));
  let target = $derived(targets[index]);
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  let overrideError = $state("");

  const nameOf = (sid: string) => members.find((m) => m.student.id === sid)?.student.studentName ?? "";
  const teamName = (id: string) => teams.find((x) => x.id === id)?.name ?? "";
  let targetName = $derived.by(() => {
    if (!target) return "";
    return target.kind === "team" ? $t("gradebook.rubric.teamLabel", { name: teamName(target.id) }) : nameOf(target.id);
  });

  function offerUndo(undo: Undo | null) {
    if (undo) notice?.show({ message: targetName, action: { label: $t("gradebook.entry.undo"), onClick: () => void undo() }, timeoutMs: 6000, progress: true });
  }

  async function set(item: GradeItemRecord, rowId: string, cell: RubricCell | null) {
    if (!target) return;
    const patch: RubricPatch = { [rowId]: cell };
    offerUndo(target.kind === "team" ? await writer.rubricTeam(item, target.id, patch) : await writer.rubric(item, target.id, patch));
  }

  /** How a row reads for the current target: its cell, whether it is locked, and its team line. */
  function rowState(item: GradeItemRecord, rowId: string, mode: RubricTeamMode): { cell?: RubricCell; locked: boolean; status?: string; reset?: () => void } {
    if (!target) return { locked: true };
    if (target.kind === "team") {
      const team = teams.find((x) => x.id === target.id);
      const cell = team ? teamValues(team, item.id, writer.entries)[rowId] : undefined;
      return mode === "individual" ? { locked: true, status: $t("gradebook.rubric.individualOnly") } : { cell, locked: false };
    }
    const cell = writer.entryOf(item.id, target.id)?.criteria?.[rowId];
    const team = teamOf(item.teams, target.id);
    if (!team || mode === "individual") return { cell, locked: false };
    if (!memberMayEdit(mode, true)) return { cell, locked: true, status: $t("gradebook.rubric.lockedTeam") };
    if (cell?.fromTeam) return { cell, locked: false, status: $t("gradebook.rubric.fromTeam") };
    const teamCell = teamValues(team, item.id, writer.entries)[rowId];
    if (!teamCell) return { cell, locked: false };
    return { cell, locked: false, status: $t("gradebook.rubric.differs"), reset: () => void set(item, rowId, { ...teamCell, fromTeam: team.id }) };
  }

  function result(item: GradeItemRecord, entry: GradeEntryRecord | undefined): string {
    if (!entry || entry.value === undefined) return $t("gradebook.rubric.noResult");
    const course = entryValue(entry, item, scheme);
    const grade = course === null ? "" : formatAverage(course);
    if (item.rubric?.content.mode === "points") return `${$t("gradebook.rubric.total", { points: formatEntry(entry, item, scheme).split("/")[0], max: item.maxPoints ?? "?" })} → ${grade}`;
    return grade;
  }

  async function setOverride(item: GradeItemRecord, sid: string, text: string) {
    overrideError = "";
    if (!text.trim()) {
      offerUndo(await writer.mark(item, sid, {}));
      return;
    }
    const mark = parseGradeInput(text, itemScale(item, scheme), scheme, item.maxPoints);
    if (!mark) {
      overrideError = $t("gradebook.rubric.invalid");
      return;
    }
    offerUndo(await writer.mark(item, sid, mark));
  }

  async function print() {
    const sheet = first?.rubric;
    if (!sheet) return;
    const sheets = members.map((m) => {
      const cells: Record<string, Record<string, RubricCell>> = {};
      const results: Record<string, { total?: string; grade?: string }> = {};
      for (const item of items) {
        const entry = writer.entryOf(item.id, m.student.id);
        const gradeId = item.rubric?.gradeId ?? "";
        cells[gradeId] = entry?.criteria ?? {};
        const course = entry ? entryValue(entry, item, scheme) : null;
        results[gradeId] = { total: entry?.value !== undefined && sheet.content.mode === "points" ? String(entry.value) : undefined, grade: course === null ? undefined : formatAverage(course) };
      }
      return { title: sheet.sheetName, content: sheet.content, gradeIds: items.map((i) => i.rubric?.gradeId ?? ""), studentName: m.student.studentName ?? "", cells, results };
    });
    await downloadRubricPdf(sheets, `${sheet.sheetName} ${first?.date ?? ""}`);
  }
</script>

<Modal open title={$t("gradebook.rubric.title", { name: first?.rubric?.sheetName ?? "" })} size="large" tall {onClose}>
  {#snippet status()}<SaveStatus status={writer.status} />{/snippet}
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-end gap-2">
      <Field label={$t("gradebook.rubric.target")} class="min-w-0 flex-1">
        {#snippet children({ id })}
          <Select {id} bind:value={current}>
            {#if teams.length}
              <optgroup label={$t("gradebook.rubric.teams")}>
                {#each teams as team (team.id)}<option value={`team:${team.id}`}>{$t("gradebook.rubric.teamLabel", { name: team.name })}</option>{/each}
              </optgroup>
            {/if}
            <optgroup label={$t("gradebook.rubric.students")}>
              {#each members as m (m.student.id)}<option value={`student:${m.student.id}`}>{m.student.studentName}</option>{/each}
            </optgroup>
          </Select>
        {/snippet}
      </Field>
      <Button iconOnly variant="outlined" severity="secondary" icon={faChevronLeft} ariaLabel={$t("gradebook.rubric.previous")} disabled={index <= 0} onClick={() => (current = keyOf(targets[index - 1]))} />
      <Button iconOnly variant="outlined" severity="secondary" icon={faChevronRight} ariaLabel={$t("gradebook.rubric.next")} disabled={index >= targets.length - 1} onClick={() => (current = keyOf(targets[index + 1]))} />
      <Button iconOnly variant="outlined" severity="secondary" icon={actionIcons.print} ariaLabel={$t("gradebook.rubric.print")} title={$t("gradebook.rubric.print")} onClick={() => void print()} />
      {#if onSettings && first}<Button iconOnly variant="outlined" severity="secondary" icon={faGear} ariaLabel={$t("gradebook.entry.settings")} title={$t("gradebook.entry.settings")} onClick={() => first && onSettings(first)} />{/if}
    </div>

    {#if target}
      {#each items as item (item.id)}
        {@const sheet = item.rubric}
        {@const grade = sheet ? gradeOf(sheet.content, sheet.gradeId) : undefined}
        {@const modes = teamModes(grade)}
        {#if sheet && grade}
          <section class="rounded-xl border border-line p-3">
            <h3 class="m-0 text-base font-semibold">{grade.title}</h3>
            {#each grade.sections as section (section.id)}
              <h4 class="mt-3 mb-0 text-sm font-semibold text-muted">{section.title}</h4>
              <div class="divide-y divide-line">
                {#each section.rows as row (row.id)}
                  {@const st = rowState(item, row.id, modes.get(row.id) ?? "individual")}
                  <RubricRowInput {row} mode={sheet.content.mode} levels={levelsOf(sheet.content)} {scheme} cell={st.cell} locked={st.locked} status={st.status} onReset={st.reset} onSet={(cell) => set(item, row.id, cell)} />
                {/each}
              </div>
            {/each}
            {#if target.kind === "student"}
              {@const sid = target.id}
              {@const entry = writer.entryOf(item.id, sid)}
              <div class="mt-3 flex flex-wrap items-end gap-3 border-t border-line pt-3">
                <div class="min-w-0 flex-1">
                  <div class="text-sm text-muted">{$t("gradebook.rubric.result")}{#if entry?.override} · {$t("gradebook.rubric.overridden")}{/if}</div>
                  <div class="text-lg font-semibold tabular-nums">{result(item, entry)}</div>
                </div>
                <Field label={$t("gradebook.rubric.overrideLabel")} info={$t("gradebook.rubric.overrideHint")} error={overrideError || undefined} compact class="w-44">
                  {#snippet children({ id })}
                    {#key `${item.id}|${sid}|${entry?.value}|${entry?.override}`}
                      <TextInput {id} size="sm" value={entry?.override ? formatEntry(entry, item, scheme).split("/")[0] : ""} onchange={(e: Event) => void setOverride(item, sid, (e.currentTarget as HTMLInputElement).value)} />
                    {/key}
                  {/snippet}
                </Field>
                {#if entry?.override}<Button size="sm" variant="text" onClick={() => void setOverride(item, sid, "")}>{$t("gradebook.rubric.clearOverride")}</Button>{/if}
              </div>
            {/if}
          </section>
        {/if}
      {/each}
    {/if}
  </div>
  <FloatingNotice bind:this={notice} placement="bottom" />
</Modal>
