<script lang="ts">
  /** Grading with a criterion sheet (issue #387, docs/dev/criterion_sheets.md): the type's own entry flow, opened instead of `GradeEntry` for items made from a sheet. Left the groups with their members and the students without a group, right the sheet of the chosen one with every grade of the sheet; each tap saves through the page's `MarkWriter` with Undo. */
  import { untrack } from "svelte";
  import { faChevronLeft, faChevronRight, faGear, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Button, FloatingNotice, Modal, SaveStatus, Select, TextInput, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeTeam, GradingScheme, RubricCell, RubricTeamMode } from "#lib/db/schema";
  import type { MarkWriter, RubricPatch, Undo } from "#lib/gradebook/markWriter.svelte";
  import { DEFAULT_TEAM_MODE, gradeOf, levelsOf, rubricProgress, teamModes, teamValues } from "#lib/gradebook/rubrics";
  import { downloadRubricPdf } from "#lib/gradebook/rubricPrint";
  import { entryValue, formatAverage, formatEntry } from "#lib/gradebook/scales";
  import { teamOf } from "#lib/gradebook/teams";
  import RubricResult from "./RubricResult.svelte";
  import RubricRowInput from "./RubricRowInput.svelte";
  import RubricTargetList, { type TargetRow } from "./RubricTargetList.svelte";
  import TeamsDialog from "./TeamsDialog.svelte";

  interface Props {
    scheme: GradingScheme;
    /** The items of one use of a sheet (same `rubricGroup`), in the sheet's order; they share one set of groups. */
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    writer: MarkWriter;
    studentId?: string;
    /** Writes the groups to every item of the use; absent on an archived course. */
    onTeams?: (teams: GradeTeam[]) => Promise<void>;
    onSettings?: (item: GradeItemRecord) => void;
    onClose: () => void;
  }

  let { scheme, items, members, writer, studentId = undefined, onTeams = undefined, onSettings = undefined, onClose }: Props = $props();

  let first = $derived(items[0]);
  let teams = $derived(first?.teams ?? []);
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  let editingTeams = $state(false);
  /** The list in group order, or by presentation date (a schedule). */
  let order = $state<"groups" | "date">("groups");

  const nameOf = (sid: string) => members.find((m) => m.student.id === sid)?.student.studentName ?? "";
  /** As the table's cell shows it. */
  const shortResult = (item: GradeItemRecord | undefined, sid: string) => {
    const entry = item && writer.entryOf(item.id, sid);
    return entry && item && entry.value !== undefined ? formatEntry(entry, item, scheme) : undefined;
  };
  const studentProgress = (sid: string) =>
    rubricProgress(items, (itemId) => {
      const entry = writer.entryOf(itemId, sid);
      return entry?.override ? null : entry?.criteria;
    });
  const teamProgress = (team: GradeTeam) => rubricProgress(items, (itemId) => teamValues(team, itemId, writer.entries), (mode) => mode !== "individual");

  /** A student's own date on this sheet use (the first item carries it like every other). */
  const dateOf = (sid: string) => (first ? writer.entryOf(first.id, sid)?.date : undefined);
  /** The members' common date; `mixed` when they differ. */
  const teamDate = (team: GradeTeam): string | undefined | "mixed" => {
    const dates = new Set(team.memberIds.map((sid) => dateOf(sid) ?? ""));
    if (dates.size > 1) return "mixed";
    return [...dates][0] || undefined;
  };
  const dateNote = (date: string | undefined | "mixed") => {
    if (date === "mixed") return $t("gradebook.rubric.mixedDates");
    return date && date !== first?.date ? $fmt.date(date) : undefined;
  };

  let rows = $derived.by<TargetRow[]>(() => {
    const student = (sid: string, nested: boolean): TargetRow => ({ key: `student:${sid}`, kind: "student", label: nameOf(sid), nested, progress: studentProgress(sid), result: shortResult(first, sid), note: nested ? undefined : dateNote(dateOf(sid)) });
    const blocks: { date: string; rows: TargetRow[] }[] = [];
    for (const team of teams) {
      const date = teamDate(team);
      const head: TargetRow = { key: `team:${team.id}`, kind: "team", label: team.name, progress: teamProgress(team), note: dateNote(date) };
      const inner = members.filter((m) => team.memberIds.includes(m.student.id)).map((m) => ({ ...student(m.student.id, true), note: date === "mixed" ? dateNote(dateOf(m.student.id)) : undefined }));
      blocks.push({ date: date === "mixed" ? "" : (date ?? first?.date ?? ""), rows: [head, ...inner] });
    }
    const alone = members.filter((m) => !teamOf(teams, m.student.id));
    if (order === "date") {
      for (const m of alone) blocks.push({ date: dateOf(m.student.id) ?? first?.date ?? "", rows: [student(m.student.id, false)] });
      // Undated last; a stable sort keeps the group order within a day.
      const dated = [...blocks].sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
      return dated.flatMap((b) => b.rows);
    }
    const out = blocks.flatMap((b) => b.rows);
    if (teams.length && alone.length) out.push({ key: "heading:alone", kind: "heading", label: $t("gradebook.rubric.withoutGroup") });
    for (const m of alone) out.push(student(m.student.id, false));
    return out;
  });
  let choices = $derived(rows.filter((r) => r.kind !== "heading"));
  let chosen = $state(untrack(() => (studentId ? `student:${studentId}` : "")));
  /** The chosen row, or the first one when it is gone (a removed group). */
  let current = $derived(choices.some((r) => r.key === chosen) ? chosen : (choices[0]?.key ?? ""));
  let index = $derived(choices.findIndex((r) => r.key === current));
  let target = $derived.by(() => {
    const [kind, id] = current.split(":");
    return id ? { kind: kind as "team" | "student", id } : undefined;
  });
  let team = $derived(target?.kind === "team" ? teams.find((x) => x.id === target.id) : undefined);
  let targetName = $derived(choices[index]?.label ?? "");
  let next = $derived(choices[index + 1]);

  /** The chosen group's members or the chosen student. */
  let targetIds = $derived.by(() => {
    if (team) return team.memberIds;
    return target ? [target.id] : [];
  });
  let shownDate = $derived.by(() => {
    if (team) return teamDate(team);
    return target ? dateOf(target.id) : undefined;
  });

  async function setDate(value: string) {
    offerUndo(await writer.dates(items, targetIds, value && value !== first?.date ? value : null));
  }

  function offerUndo(undo: Undo | null) {
    if (undo) notice?.show({ message: targetName, action: { label: $t("gradebook.entry.undo"), onClick: () => void undo() }, timeoutMs: 6000, progress: true });
  }

  const forTeam = async (item: GradeItemRecord, teamId: string, patch: RubricPatch) => offerUndo(await writer.rubricTeam(item, teamId, patch));
  const forStudent = async (item: GradeItemRecord, sid: string, patch: RubricPatch) => offerUndo(await writer.rubric(item, sid, patch));
  const sameCell = (a: RubricCell | undefined, b: RubricCell | undefined) => a?.value === b?.value && (a?.text ?? "") === (b?.text ?? "");

  type RowState = { cell?: RubricCell; status?: string; onSet: (cell: RubricCell | null) => void; reset?: () => void };

  /** How a row reads and writes for the chosen one: a group writes to its members, a member's shared row to the whole group, a changeable row only to them. */
  function rowState(item: GradeItemRecord, rowId: string, mode: RubricTeamMode): RowState {
    if (team) {
      const teamId = team.id;
      return { cell: teamValues(team, item.id, writer.entries)[rowId], onSet: (cell) => void forTeam(item, teamId, { [rowId]: cell }) };
    }
    const sid = target?.id ?? "";
    const cell = writer.entryOf(item.id, sid)?.criteria?.[rowId];
    const own: RowState = { cell, onSet: (c) => void forStudent(item, sid, { [rowId]: c }) };
    const group = teamOf(item.teams, sid);
    if (!group || mode === "individual") return own;
    if (mode === "common") {
      const status = $t("gradebook.rubric.appliesToGroup", { name: group.name, count: group.memberIds.length });
      return { cell, status, onSet: (c) => void forTeam(item, group.id, { [rowId]: c }) };
    }
    if (cell?.fromTeam) return { ...own, status: $t("gradebook.rubric.fromTeam", { name: group.name }) };
    const groupCell = teamValues(group, item.id, writer.entries)[rowId];
    if (!groupCell || sameCell(cell, groupCell)) return own;
    return { ...own, status: $t("gradebook.rubric.differs", { name: group.name }), reset: () => void forStudent(item, sid, { [rowId]: { ...groupCell, fromTeam: group.id } }) };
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

<Modal open title={$t("gradebook.rubric.title", { name: first?.rubric?.sheetName ?? "" })} size="full" {onClose}>
  {#snippet status()}<SaveStatus status={writer.status} />{/snippet}
  <div class="flex flex-col gap-3 @3xl:h-full">
    <div class="flex w-full items-center gap-2 @3xl:hidden">
      <RubricTargetList {rows} {current} variant="select" onSelect={(key) => (chosen = key)} class="min-w-0 flex-1" />
      <Button iconOnly variant="outlined" severity="secondary" icon={faChevronLeft} ariaLabel={$t("gradebook.rubric.previous")} disabled={index <= 0} onClick={() => (chosen = choices[index - 1].key)} />
      <Button iconOnly variant="outlined" severity="secondary" icon={faChevronRight} ariaLabel={$t("gradebook.rubric.next")} disabled={!next} onClick={() => next && (chosen = next.key)} />
    </div>

    <div class="grid grid-cols-1 gap-4 @3xl:min-h-0 @3xl:flex-1 @3xl:grid-cols-[18rem_minmax(0,1fr)]">
      <div class="hidden min-h-0 flex-col gap-2 @3xl:flex">
        <Select size="sm" value={order} aria-label={$t("gradebook.rubric.order")} onchange={(e: Event) => (order = (e.currentTarget as HTMLSelectElement).value as "groups" | "date")}>
          <option value="groups">{$t("gradebook.rubric.orderGroups")}</option>
          <option value="date">{$t("gradebook.rubric.orderDate")}</option>
        </Select>
        <RubricTargetList {rows} {current} variant="list" onSelect={(key) => (chosen = key)} class="min-h-0 flex-1 overflow-y-auto rounded-xl border border-line p-1" />
      </div>
      <div class="flex min-w-0 flex-col gap-3 @3xl:min-h-0 @3xl:overflow-y-auto">
        {#if target}
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h3 class="m-0 text-lg font-semibold">{targetName}</h3>
            {#if team}<span class="text-sm text-muted">{$t("gradebook.rubric.groupHint", { count: team.memberIds.length })}</span>{/if}
            <label class="flex items-center gap-2 text-sm text-muted">
              {$t("gradebook.rubric.date")}
              <TextInput size="sm" type="date" class="w-40" value={shownDate === "mixed" ? "" : (shownDate ?? first?.date ?? "")} placeholder={shownDate === "mixed" ? $t("gradebook.rubric.mixedDates") : undefined} onchange={(e: Event) => void setDate((e.currentTarget as HTMLInputElement).value)} />
            </label>
            {#if shownDate === "mixed"}<span class="text-xs text-muted">{$t("gradebook.rubric.mixedDates")}</span>{/if}
            <div class="ms-auto flex gap-2">
              {#if onTeams}<Button size="sm" variant="outlined" severity="secondary" icon={faUsers} onClick={() => (editingTeams = true)}>{$t("gradebook.teams.title")}</Button>{/if}
              <Button size="sm" iconOnly variant="outlined" severity="secondary" icon={actionIcons.print} ariaLabel={$t("gradebook.rubric.print")} title={$t("gradebook.rubric.print")} onClick={() => void print()} />
              {#if onSettings && first}<Button size="sm" iconOnly variant="outlined" severity="secondary" icon={faGear} ariaLabel={$t("gradebook.entry.settings")} title={$t("gradebook.entry.settings")} onClick={() => first && onSettings(first)} />{/if}
            </div>
          </div>
          {#each items as item (item.id)}
            {@const sheet = item.rubric}
            {@const grade = sheet ? gradeOf(sheet.content, sheet.gradeId) : undefined}
            {@const modes = teamModes(grade)}
            {#if sheet && grade}
              {@const modeOf = (rowId: string) => modes.get(rowId) ?? DEFAULT_TEAM_MODE}
              {@const perStudent = team ? grade.sections.flatMap((s) => s.rows).filter((r) => modeOf(r.id) === "individual").length : 0}
              <section class="flex flex-col">
                {#if items.length > 1}<h4 class="m-0 border-b border-line pb-1 text-base font-semibold">{grade.title}</h4>{/if}
                {#each grade.sections as section (section.id)}
                  {@const shown = section.rows.filter((r) => !team || modeOf(r.id) !== "individual")}
                  {#if shown.length}
                    <h5 class="mt-2 mb-0 text-xs font-semibold tracking-wide text-muted uppercase">{section.title}</h5>
                    <div class="divide-y divide-line">
                      {#each shown as row (row.id)}
                        {@const st = rowState(item, row.id, modeOf(row.id))}
                        <RubricRowInput {row} mode={sheet.content.mode} levels={levelsOf(sheet.content)} {scheme} cell={st.cell} status={st.status} onReset={st.reset} onSet={st.onSet} />
                      {/each}
                    </div>
                  {/if}
                {/each}
                {#if perStudent}<p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.rubric.perStudentRows", { count: perStudent })}</p>{/if}
                {#if team}
                  <p class="mt-2 mb-0 border-t border-line pt-2 text-sm text-muted">
                    {team.memberIds.filter((sid) => nameOf(sid)).map((sid) => `${nameOf(sid)} ${shortResult(item, sid) ?? "–"}`).join(" · ")}
                  </p>
                {:else}
                  <div class="mt-2 border-t border-line pt-2"><RubricResult {item} studentId={target.id} {scheme} {writer} onSaved={offerUndo} /></div>
                {/if}
              </section>
            {/if}
          {/each}
          {#if next}
            <div class="flex justify-end pb-1">
              <Button variant="outlined" iconRight={faChevronRight} onClick={() => (chosen = next.key)}>{$t("gradebook.rubric.nextOne", { name: next.label })}</Button>
            </div>
          {/if}
        {/if}
      </div>
    </div>
  </div>
  <FloatingNotice bind:this={notice} placement="bottom" />
</Modal>

{#if editingTeams && onTeams}
  <TeamsDialog {teams} {members} exportName={first?.rubric?.sheetName} onSave={onTeams} onClose={() => (editingTeams = false)} />
{/if}
