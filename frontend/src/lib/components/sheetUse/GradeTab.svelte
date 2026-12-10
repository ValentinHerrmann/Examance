<script lang="ts" module>
  /** Who is graded: a group (its members) or one student. */
  export interface GradeTarget {
    label: string;
    studentIds: string[];
  }
</script>

<script lang="ts">
  /** Grading a presentation or project on its page (issue #387, docs/dev/criterion_sheets.md): left the plan in schedule order (groups with their members, students presenting alone), right the sheet of the chosen one with every grade of the sheet; each tap saves through the page's `MarkWriter` with Undo. */
  import { untrack } from "svelte";
  import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Button, FloatingNotice, LinkButton } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeTeam, GradingScheme, RubricCell, RubricTeamMode } from "#lib/db/schema";
  import type { MarkWriter, RubricPatch, Undo } from "#lib/gradebook/markWriter.svelte";
  import { DEFAULT_TEAM_MODE, gradeOf, levelsOf, rubricProgress, teamModes, teamValues } from "#lib/gradebook/rubrics";
  import { formatEntry } from "#lib/gradebook/scales";
  import { planMembers, scheduleOrder, type PlanRow } from "#lib/gradebook/sheetPlan";
  import { teamOf } from "#lib/gradebook/teams";
  import RubricResult from "#lib/components/gradebook/RubricResult.svelte";
  import RubricRowInput from "#lib/components/gradebook/RubricRowInput.svelte";
  import RubricTargetList, { type TargetRow } from "#lib/components/gradebook/RubricTargetList.svelte";
  import { countedEntries, isUnconfirmedAgentEntry } from "#lib/gradebook/agentGrades";

  interface Props {
    scheme: GradingScheme;
    /** The items of the use, in the sheet's order; they share one plan. */
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    rows: readonly PlanRow[];
    writer: MarkWriter;
    /** Opens on this slot or student (from a link). */
    startSlot?: string;
    startStudent?: string;
    /** The one graded now, for printing their sheet. */
    target?: GradeTarget | null;
    onPlan: () => void;
  }

  let { scheme, items, members, rows: plan, writer, startSlot = undefined, startStudent = undefined, target: shown = $bindable(null), onPlan }: Props = $props();

  let first = $derived(items[0]);
  let teams = $derived(first?.teams ?? []);
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  const now = today();

  const activeMembers = (group: GradeTeam) => planMembers(plan, group);
  const nameOf = (sid: string) => members.find((m) => m.student.id === sid)?.student.studentName ?? "";
  /** As the table's cell shows it. */
  const shortResult = (item: GradeItemRecord | undefined, sid: string) => {
    const entry = item && writer.entryOf(item.id, sid);
    return entry && item && entry.value !== undefined ? formatEntry(entry, item, scheme) : undefined;
  };
  const studentProgress = (sid: string) =>
    rubricProgress(items, (itemId) => {
      const entry = writer.entryOf(itemId, sid);
      if (isUnconfirmedAgentEntry(entry)) return undefined;
      return entry?.override ? null : entry?.criteria;
    });
  const aiOpen = (sid: string) => items.some((i) => isUnconfirmedAgentEntry(writer.entryOf(i.id, sid)));
  const teamProgress = (team: GradeTeam) => rubricProgress(items, (itemId) => teamValues(team, itemId, countedEntries(writer.entries)), (mode) => mode !== "individual");
  const slotKey = (row: PlanRow) => (row.team ? `team:${row.team.id}` : `student:${row.studentIds[0]}`);

  let ordered = $derived(scheduleOrder(plan).filter((r) => r.studentIds.length));
  let rows = $derived.by<TargetRow[]>(() => {
    const out: TargetRow[] = [];
    let day: string | null = null;
    for (const row of ordered) {
      const date = row.slot.date ?? "";
      if (date !== day) {
        out.push({ key: `heading:${date}`, kind: "heading", label: date ? $fmt.date(date) : $t("gradebook.plan.undated") });
        day = date;
      }
      const sid = row.studentIds[0];
      if (!row.team) {
        out.push({ key: slotKey(row), kind: "student", label: nameOf(sid), progress: studentProgress(sid), result: shortResult(first, sid), note: row.slot.topic, aiOpen: aiOpen(sid) });
        continue;
      }
      out.push({ key: slotKey(row), kind: "team", label: row.team.name, progress: teamProgress(row.team), note: row.slot.topic, aiOpen: row.studentIds.some(aiOpen) });
      for (const id of row.studentIds) out.push({ key: `student:${id}`, kind: "student", label: nameOf(id), nested: true, progress: studentProgress(id), result: shortResult(first, id), aiOpen: aiOpen(id) });
    }
    return out;
  });
  let choices = $derived(rows.filter((r) => r.kind !== "heading"));

  /** Where the page opens: the linked one, else today's first slot not done, else the first not done. */
  function startKey(): string {
    if (startStudent) return `student:${startStudent}`;
    const linked = startSlot ? plan.find((r) => r.slot.id === startSlot) : undefined;
    if (linked) return slotKey(linked);
    const open = (r: PlanRow) => (r.team ? teamProgress(r.team) : studentProgress(r.studentIds[0])) !== "done";
    const pick = ordered.find((r) => r.slot.date === now && open(r)) ?? ordered.find(open) ?? ordered[0];
    return pick ? slotKey(pick) : "";
  }

  let chosen = $state(untrack(startKey));
  let current = $derived(choices.some((r) => r.key === chosen) ? chosen : (choices[0]?.key ?? ""));
  let index = $derived(choices.findIndex((r) => r.key === current));
  let target = $derived.by(() => {
    const [kind, id] = current.split(":");
    return id ? { kind: kind as "team" | "student", id } : undefined;
  });
  let team = $derived(target?.kind === "team" ? teams.find((x) => x.id === target.id) : undefined);
  let targetName = $derived(choices[index]?.label ?? "");
  let next = $derived(choices[index + 1]);
  /** The slot of the chosen one: its own, or its group's. */
  let slot = $derived(team ? plan.find((r) => r.team?.id === team?.id) : plan.find((r) => target && r.studentIds.includes(target.id)));
  let slotNumber = $derived(slot ? ordered.indexOf(slot) + 1 : 0);

  /** The chosen group's members or the chosen student. */
  let targetIds = $derived.by(() => {
    if (team) return activeMembers(team);
    return target ? [target.id] : [];
  });

  $effect.pre(() => {
    const ids = targetIds;
    const label = targetName;
    untrack(() => (shown = ids.length ? { label, studentIds: [...ids] } : null));
  });

  function offerUndo(undo: Undo | null) {
    if (undo) notice?.show({ message: targetName, action: { label: $t("gradebook.entry.undo"), onClick: () => void undo() }, timeoutMs: 6000, progress: true });
  }

  const forTeam = async (item: GradeItemRecord, teamId: string, patch: RubricPatch) => {
    // Only current members: a team's stored list may still hold students who left or were deleted.
    const group = item.teams?.find((g) => g.id === teamId);
    offerUndo(await writer.rubricTeam(item, teamId, patch, group ? activeMembers(group) : []));
  };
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
      const status = $t("gradebook.rubric.appliesToGroup", { name: group.name, count: activeMembers(group).length });
      return { cell, status, onSet: (c) => void forTeam(item, group.id, { [rowId]: c }) };
    }
    if (cell?.fromTeam === group.id) return { ...own, status: $t("gradebook.rubric.fromTeam", { name: group.name }) };
    const groupCell = teamValues(group, item.id, writer.entries)[rowId];
    if (!groupCell || sameCell(cell, groupCell)) return own;
    return { ...own, status: $t("gradebook.rubric.differs", { name: group.name }), reset: () => void forStudent(item, sid, { [rowId]: { ...groupCell, fromTeam: group.id } }) };
  }
</script>

<div class="flex flex-col gap-3 @3xl:min-h-0 @3xl:flex-1">
  <div class="flex w-full items-center gap-2 @3xl:hidden">
    <RubricTargetList {rows} {current} variant="select" onSelect={(key) => (chosen = key)} class="min-w-0 flex-1" />
    <Button iconOnly variant="outlined" severity="secondary" icon={faChevronLeft} ariaLabel={$t("gradebook.rubric.previous")} disabled={index <= 0} onClick={() => (chosen = choices[index - 1].key)} />
    <Button iconOnly variant="outlined" severity="secondary" icon={faChevronRight} ariaLabel={$t("gradebook.rubric.next")} disabled={!next} onClick={() => next && (chosen = next.key)} />
  </div>

  <div class="grid grid-cols-1 gap-4 @3xl:min-h-0 @3xl:flex-1 @3xl:grid-cols-[18rem_minmax(0,1fr)]">
    <RubricTargetList {rows} {current} variant="list" onSelect={(key) => (chosen = key)} class="hidden min-h-0 overflow-y-auto rounded-xl border border-line p-1 @3xl:block" />
    <div class="flex min-w-0 flex-col gap-3 @3xl:min-h-0 @3xl:overflow-y-auto">
      {#if target}
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 class="m-0 text-lg font-semibold">{targetName}</h3>
          {#if team}<span class="text-sm text-muted">{$t("gradebook.rubric.groupHint", { count: activeMembers(team).length })}</span>{/if}
          {#if slot?.slot.topic}<span class="text-sm">{slot.slot.topic}</span>{/if}
          <span class="text-sm text-muted">{slot?.slot.date ? $fmt.date(slot.slot.date) : $t("gradebook.plan.undated")}{slotNumber ? ` · ${$t("gradebook.plan.position", { n: slotNumber, count: ordered.length })}` : ""}</span>
          <LinkButton class="text-sm" onClick={onPlan}>{$t("gradebook.plan.change")}</LinkButton>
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
                {@const visible = section.rows.filter((r) => !team || modeOf(r.id) !== "individual")}
                {#if visible.length}
                  <h5 class="mt-2 mb-0 text-xs font-semibold tracking-wide text-muted uppercase">{section.title}</h5>
                  <div class="divide-y divide-line">
                    {#each visible as row (row.id)}
                      {@const st = rowState(item, row.id, modeOf(row.id))}
                      <RubricRowInput {row} mode={sheet.content.mode} levels={levelsOf(sheet.content)} {scheme} cell={st.cell} status={st.status} onReset={st.reset} onSet={st.onSet} />
                    {/each}
                  </div>
                {/if}
              {/each}
              {#if perStudent}<p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.rubric.perStudentRows", { count: perStudent })}</p>{/if}
              {#if team}
                <p class="mt-2 mb-0 border-t border-line pt-2 text-sm text-muted">
                  {activeMembers(team).map((sid) => `${nameOf(sid)} ${shortResult(item, sid) ?? "–"}`).join(" · ")}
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
      {:else}
        <p class="m-0 text-muted">{$t("gradebook.plan.empty")}</p>
      {/if}
    </div>
  </div>
</div>
<FloatingNotice bind:this={notice} placement="bottom" />
