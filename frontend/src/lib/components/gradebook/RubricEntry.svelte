<script lang="ts">
  /** Grading with a criterion sheet (issue #387, docs/dev/criterion_sheets.md): the type's own entry flow, opened instead of `GradeEntry` for items made from a sheet. Left the groups with their members and the students without a group, right the sheet of the chosen one with every grade of the sheet; each tap saves through the page's `MarkWriter` with Undo. */
  import { untrack } from "svelte";
  import { faChevronLeft, faChevronRight, faGear, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, FloatingNotice, Modal, SaveStatus, actionIcons } from "#lib/components/ui";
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

  let rows = $derived.by<TargetRow[]>(() => {
    const out: TargetRow[] = [];
    const student = (sid: string, nested: boolean): TargetRow => ({ key: `student:${sid}`, kind: "student", label: nameOf(sid), nested, progress: studentProgress(sid), result: shortResult(first, sid) });
    for (const team of teams) {
      out.push({ key: `team:${team.id}`, kind: "team", label: team.name, progress: teamProgress(team) });
      for (const m of members) if (team.memberIds.includes(m.student.id)) out.push(student(m.student.id, true));
    }
    const alone = members.filter((m) => !teamOf(teams, m.student.id));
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

<Modal open title={$t("gradebook.rubric.title", { name: first?.rubric?.sheetName ?? "" })} size="large" tall {onClose}>
  {#snippet status()}<SaveStatus status={writer.status} />{/snippet}
  <div class="flex flex-col gap-3 @3xl:h-full">
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex w-full items-center gap-2 @3xl:hidden">
        <RubricTargetList {rows} {current} variant="select" onSelect={(key) => (chosen = key)} class="min-w-0 flex-1" />
        <Button iconOnly variant="outlined" severity="secondary" icon={faChevronLeft} ariaLabel={$t("gradebook.rubric.previous")} disabled={index <= 0} onClick={() => (chosen = choices[index - 1].key)} />
        <Button iconOnly variant="outlined" severity="secondary" icon={faChevronRight} ariaLabel={$t("gradebook.rubric.next")} disabled={!next} onClick={() => next && (chosen = next.key)} />
      </div>
      <div class="ms-auto flex gap-2">
        {#if onTeams}<Button variant="outlined" severity="secondary" icon={faUsers} onClick={() => (editingTeams = true)}>{$t("gradebook.teams.title")}</Button>{/if}
        <Button iconOnly variant="outlined" severity="secondary" icon={actionIcons.print} ariaLabel={$t("gradebook.rubric.print")} title={$t("gradebook.rubric.print")} onClick={() => void print()} />
        {#if onSettings && first}<Button iconOnly variant="outlined" severity="secondary" icon={faGear} ariaLabel={$t("gradebook.entry.settings")} title={$t("gradebook.entry.settings")} onClick={() => first && onSettings(first)} />{/if}
      </div>
    </div>

    <div class="grid grid-cols-1 gap-4 @3xl:min-h-0 @3xl:flex-1 @3xl:grid-cols-[16rem_minmax(0,1fr)]">
      <RubricTargetList {rows} {current} variant="list" onSelect={(key) => (chosen = key)} class="hidden min-h-0 overflow-y-auto rounded-xl border border-line p-1 @3xl:block" />
      <div class="flex min-w-0 flex-col gap-4 @3xl:min-h-0 @3xl:overflow-y-auto">
        {#if target}
          <h3 class="m-0 text-lg font-semibold">{targetName}</h3>
          {#if team}<p class="m-0 text-sm text-muted">{$t("gradebook.rubric.groupHint", { count: team.memberIds.length })}</p>{/if}
          {#each items as item (item.id)}
            {@const sheet = item.rubric}
            {@const grade = sheet ? gradeOf(sheet.content, sheet.gradeId) : undefined}
            {@const modes = teamModes(grade)}
            {#if sheet && grade}
              {@const modeOf = (rowId: string) => modes.get(rowId) ?? DEFAULT_TEAM_MODE}
              {@const perStudent = team ? grade.sections.flatMap((s) => s.rows).filter((r) => modeOf(r.id) === "individual").length : 0}
              <section class="rounded-xl border border-line p-3">
                {#if items.length > 1}<h4 class="m-0 text-base font-semibold">{grade.title}</h4>{/if}
                {#each grade.sections as section (section.id)}
                  {@const shown = section.rows.filter((r) => !team || modeOf(r.id) !== "individual")}
                  {#if shown.length}
                    <h5 class="mt-3 mb-0 text-sm font-semibold text-muted first:mt-0">{section.title}</h5>
                    <div class="divide-y divide-line">
                      {#each shown as row (row.id)}
                        {@const st = rowState(item, row.id, modeOf(row.id))}
                        <RubricRowInput {row} mode={sheet.content.mode} levels={levelsOf(sheet.content)} {scheme} cell={st.cell} status={st.status} onReset={st.reset} onSet={st.onSet} />
                      {/each}
                    </div>
                  {/if}
                {/each}
                {#if perStudent}<p class="mt-3 mb-0 text-sm text-muted">{$t("gradebook.rubric.perStudentRows", { count: perStudent })}</p>{/if}
                {#if team}
                  <p class="mt-3 mb-0 border-t border-line pt-3 text-sm text-muted">
                    {team.memberIds.filter((sid) => nameOf(sid)).map((sid) => `${nameOf(sid)} ${shortResult(item, sid) ?? "–"}`).join(" · ")}
                  </p>
                {:else}
                  <RubricResult {item} studentId={target.id} {scheme} {writer} onSaved={offerUndo} />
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
  <TeamsDialog {teams} {members} onSave={onTeams} onClose={() => (editingTeams = false)} />
{/if}
