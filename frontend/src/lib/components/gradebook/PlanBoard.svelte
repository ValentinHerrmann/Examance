<script lang="ts">
  /** The one group editor of the gradebook (issues #375, #387, #430): groups as cards beside the students (seating plan or list); students are dragged (mouse, touch, pen, keyboard) or picked by tap and placed onto a group, onto "New group" for a group of their own, or back to the students. With `schedule` it is the plan of a presentation or project: every group has its order, date and topic, and students in no group present alone. Groups also come from and go to Artemis team files. */
  import { get } from "svelte/store";
  import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor } from "@dnd-kit/svelte";
  import { Accessibility, type DragDropManagerInput, type DragEndEvent, type DragOverEvent, type DragStartEvent, type Draggable, type Droppable } from "@dnd-kit/dom";
  import { faFileExport, faFileImport, faPlus, faShuffle, faSort } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Button, ConfirmDialog, Menu, MenuItem, Select, TextInput } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import { ArtemisTeamsError, matchArtemisTeams, parseArtemisTeams, type ArtemisTeamsMatch, type TeamStudent } from "#lib/gradebook/artemisTeams";
  import { saveArtemisLogins } from "#lib/gradebook/gradebookData";
  import { addGroup, groupNumbers, makeGroups, moveSlot, moveStudent, planRows, removeGroup, scheduleOrder, setSlot, shuffled, withTeams, type PlanRow, type SheetPlan } from "#lib/gradebook/sheetPlan";
  import { sessionStore } from "#lib/stores/session";
  import ArtemisExport from "./ArtemisExport.svelte";
  import NewGroupCard from "./NewGroupCard.svelte";
  import PlanCard from "./PlanCard.svelte";
  import PlanPool from "./PlanPool.svelte";
  import TeamImportPreview from "./TeamImportPreview.svelte";

  interface Props {
    plan: SheetPlan;
    /** The course's active students in class-list order. */
    members: readonly CourseMember[];
    onChange: (plan: SheetPlan) => void;
    /** Order, date and topic per group; students in no group present alone. */
    schedule?: boolean;
    /** Names the exported team file. */
    exportName?: string;
    /** The course, for the audit entry of the Artemis export. */
    courseId?: string;
    readonly?: boolean;
    /** Big type for a projector (#430, `PlanProjector`): the toolbar keeps only "Add group" and "Sort by date"; everything stays editable. */
    presentation?: boolean;
    /** The course's active seating plan, the students' default view. */
    seating?: SeatingPlan;
    /** Nicknames on seats, by student id. */
    seatNames?: Record<string, string>;
  }

  let { plan, members, onChange, schedule = false, exportName = "", courseId = "", readonly = false, presentation = false, seating, seatNames }: Props = $props();

  let ids = $derived(members.map((m) => m.student.id));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let rows = $derived(planRows(plan, ids));
  /** The groups with their place among all slots; students alone have no card. */
  let cards = $derived(rows.flatMap((row, index) => (row.team ? [{ row: row as PlanRow & { team: NonNullable<PlanRow["team"]> }, index }] : [])).map((card, i) => ({ ...card, number: i + 1 })));
  let numbers = $derived(groupNumbers(rows));
  /** A chip picked for placing by tap or Enter. */
  let picked = $state<string | null>(null);
  let groupSize = $state("3");
  let groupOrder = $state<"list" | "random">("list");
  let confirmGroups = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let preview = $state.raw<ArtemisTeamsMatch | null>(null);
  let fileError = $state("");
  let exporter: ReturnType<typeof ArtemisExport> | undefined = $state();
  /** Logins learned by an import here, before the members are loaded again. */
  let learned = $state.raw<ReadonlyMap<string, string>>(new Map());
  let students = $derived<TeamStudent[]>(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "", login: learned.get(m.student.id) ?? m.student.artemisLogin })));

  const nameOf = (id: string) => names.get(id) ?? "";
  const change = (next: SheetPlan) => {
    picked = null;
    onChange(next);
  };
  const place = (sid: string, teamId: string | null) => change(moveStudent(plan, ids, sid, teamId));

  function nextName(): string {
    const taken = new Set(plan.teams.map((team) => team.name));
    let n = plan.teams.length + 1;
    while (taken.has(translate("gradebook.teams.name", { n }))) n++;
    return translate("gradebook.teams.name", { n });
  }

  function askGroups() {
    if (plan.teams.length) confirmGroups = true;
    else buildGroups();
  }

  function buildGroups() {
    confirmGroups = false;
    const size = Number.parseInt(groupSize, 10);
    if (Number.isNaN(size) || size < 1) return;
    change(makeGroups(groupOrder === "random" ? shuffled(ids) : ids, size, (n) => translate("gradebook.teams.name", { n })));
  }

  /** A student onto a group, onto "New group" (a group of their own) or back to the students; a card onto another card's place. */
  function dragEnd(event: DragEndEvent) {
    const { source, target } = event.operation;
    if (event.canceled || !source || !target) return;
    const data = target.data as { slotId?: string; teamId?: string; index?: number };
    if (source.type === "student") {
      const sid = (source.data as { studentId: string }).studentId;
      if (target.id === "pool") place(sid, null);
      else if (target.id === "new") newGroup(sid);
      else if (data.teamId) place(sid, data.teamId);
    } else if (source.type === "card" && data.index !== undefined && data.slotId !== (source.data as { slotId: string }).slotId) {
      change(moveSlot(plan, ids, (source.data as { slotId: string }).slotId, data.index));
    }
  }

  /** An empty group, or a group of one named after the student. */
  const newGroup = (sid?: string) => change(sid ? addGroup(plan, ids, nameOf(sid) || nextName(), undefined, [sid]) : addGroup(plan, ids, nextName()));

  const labelOf = (item: Draggable | Droppable | null | undefined) => {
    if (!item) return "";
    if (item.id === "pool") return translate("gradebook.plan.pool");
    if (item.id === "new") return translate("gradebook.plan.newGroup");
    return (item.data as { name?: string } | undefined)?.name ?? "";
  };
  type PluginList = Exclude<DragDropManagerInput["plugins"], ((...args: never[]) => unknown) | undefined>;
  const plugins = (defaults: PluginList): PluginList =>
    defaults.map((p) =>
      p === Accessibility
        ? Accessibility.configure({
            screenReaderInstructions: { draggable: translate("gradebook.plan.dnd.instructions") },
            announcements: {
              dragstart: ({ operation }: DragStartEvent) => translate("gradebook.plan.dnd.pickedUp", { name: labelOf(operation.source) }),
              dragover: ({ operation }: DragOverEvent) => (operation.target ? translate("gradebook.plan.dnd.over", { name: labelOf(operation.source), target: labelOf(operation.target) }) : undefined),
              dragend: ({ operation, canceled }: DragEndEvent) =>
                canceled || !operation.target ? translate("gradebook.plan.dnd.canceled", { name: labelOf(operation.source) }) : translate("gradebook.plan.dnd.dropped", { name: labelOf(operation.source), target: labelOf(operation.target) }),
            },
          })
        : p,
    );
  /** Enter stays the pick (`PlanChip`); Space starts a keyboard drag. */
  const sensors = [PointerSensor, KeyboardSensor.configure({ keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter", "Tab"], up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"] } })];

  async function filePicked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    fileError = "";
    try {
      preview = matchArtemisTeams(parseArtemisTeams(await file.text()), students, plan.teams);
    } catch (err) {
      fileError = err instanceof ArtemisTeamsError ? $t(`gradebook.teams.artemis.problems.${err.code}`) : String(err);
    }
  }

  function applyImport() {
    if (!preview) return;
    const { teams, logins } = preview;
    preview = null;
    change(withTeams(plan, ids, teams));
    if (logins.size === 0) return;
    learned = new Map([...learned, ...logins]);
    saveArtemisLogins(members, logins, get(sessionStore).sessionKey).catch((err: unknown) => (fileError = err instanceof Error ? err.message : String(err)));
  }

  /** The cards by day, in the plan's order; a new day starts where the date changes. */
  let days = $derived.by(() => {
    const out: { date: string; cards: typeof cards }[] = [];
    for (const card of cards) {
      const date = schedule ? (card.row.slot.date ?? "") : "";
      if (out.at(-1)?.date === date) out.at(-1)?.cards.push(card);
      else out.push({ date, cards: [card] });
    }
    return out;
  });
  let sorted = $derived(scheduleOrder(rows).every((r, i) => r === rows[i]));
  let grid = $derived(presentation ? "grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]" : "grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))]");
</script>

<div class="@container flex flex-col gap-3">
  {#if !readonly}
    <div class="flex flex-wrap items-center gap-2">
      <Button size={presentation ? "md" : "sm"} variant="outlined" icon={faPlus} onClick={() => newGroup()}>{$t("gradebook.teams.add")}</Button>
      {#if !presentation}
      <div class="flex items-center gap-1">
        <span class="text-sm text-muted">{$t("gradebook.plan.makeGroups")}</span>
        <TextInput size="sm" class="w-14" inputmode="numeric" bind:value={groupSize} aria-label={$t("gradebook.plan.groupSize")} />
        <Select size="sm" class="w-32" bind:value={groupOrder} aria-label={$t("gradebook.plan.groupOrder")}>
          <option value="list">{$t("gradebook.plan.byList")}</option>
          <option value="random">{$t("gradebook.plan.random")}</option>
        </Select>
        <Button size="sm" variant="outlined" icon={faShuffle} onClick={askGroups}>{$t("gradebook.plan.build")}</Button>
      </div>
      {/if}
      {#if schedule && !sorted}
        <Button size={presentation ? "md" : "sm"} variant="text" icon={faSort} onClick={() => change({ teams: plan.teams, schedule: scheduleOrder(rows).map((r) => r.slot) })}>{$t("gradebook.plan.sortByDate")}</Button>
      {/if}
      {#if !presentation}
      <Menu label={$t("gradebook.teams.artemis.menu")} icon={faFileImport} align="end">
        {#snippet children({ close })}
          <MenuItem icon={faFileImport} onSelect={() => { close(); fileInput?.click(); }}>{$t("gradebook.teams.artemis.import")}</MenuItem>
          <MenuItem icon={faFileExport} disabled={!plan.teams.length} onSelect={() => { close(); exporter?.run(); }}>{$t("gradebook.teams.artemis.export")}</MenuItem>
        {/snippet}
      </Menu>
      <input bind:this={fileInput} type="file" accept=".json,application/json" class="hidden" onchange={filePicked} />
      {/if}
      {#if picked}<span class="{presentation ? 'text-lg' : 'text-sm'} text-accent" role="status">{$t("gradebook.plan.pickedHint", { name: nameOf(picked) })}</span>{/if}
    </div>
  {/if}
  {#if fileError}<p class="m-0 text-sm text-danger-fg" role="alert">{fileError}</p>{/if}

  <DragDropProvider {plugins} {sensors} onDragEnd={dragEnd}>
    <div class="grid min-w-0 gap-4 @4xl:grid-cols-[minmax(0,1fr)_minmax(18rem,30%)] @4xl:items-start">
      <div class="flex min-w-0 flex-col gap-3">
        {#each days as day, d (d)}
          {#if schedule}
            <h3 class="m-0 font-semibold tracking-wide text-muted uppercase {presentation ? 'text-lg' : 'text-xs'}">{day.date ? $fmt.date(day.date) : $t("gradebook.plan.undated")}</h3>
          {/if}
          <div class="grid gap-3 {grid}">
            {#each day.cards as { row, index, number } (row.slot.id)}
              <PlanCard
                {row}
                {index}
                {number}
                {schedule}
                {readonly}
                large={presentation}
                {picked}
                canMoveUp={number > 1}
                canMoveDown={number < cards.length}
                {nameOf}
                onPick={(sid) => (picked = sid)}
                onPlace={(sid) => place(sid, row.team.id)}
                onRemoveMember={(sid) => place(sid, null)}
                onSlot={(c) => change(setSlot(plan, ids, row.slot.id, c.name === "" ? { ...c, name: nextName() } : c))}
                onMove={(step) => change(moveSlot(plan, ids, row.slot.id, cards[number - 1 + step].index))}
                onRemove={() => change(removeGroup(plan, ids, row.team.id))}
              />
            {/each}
            {#if !readonly && d === days.length - 1}<NewGroupCard large={presentation} {picked} onAdd={newGroup} />{/if}
          </div>
        {:else}
          {#if !readonly}<div class="grid gap-3 {grid}"><NewGroupCard large={presentation} {picked} onAdd={newGroup} /></div>{/if}
        {/each}
      </div>
      <div class="min-w-0 @4xl:sticky @4xl:top-2">
        <PlanPool {members} {numbers} {seating} {seatNames} {picked} {readonly} large={presentation} onPick={(sid) => (picked = sid)} onTakeOut={(sid) => place(sid, null)} />
      </div>
    </div>
    <DragOverlay dropAnimation={null}>
      {#snippet children(source)}
        <span class="inline-flex items-center rounded-full border border-primary bg-surface-raised font-semibold shadow-lg {presentation ? 'px-3 py-1 text-xl' : 'px-2 py-0.5 text-sm'}">{labelOf(source)}</span>
      {/snippet}
    </DragOverlay>
  </DragDropProvider>
</div>

{#if preview}
  <TeamImportPreview match={preview} {nameOf} onApply={applyImport} onClose={() => (preview = null)} />
{/if}
<ArtemisExport bind:this={exporter} teams={plan.teams} {students} name={exportName} {courseId} />
<ConfirmDialog
  open={confirmGroups}
  title={$t("gradebook.plan.build")}
  message={$t("gradebook.plan.replaceGroups")}
  confirmText={$t("gradebook.plan.build")}
  cancelText={$t("common.cancel")}
  onConfirm={buildGroups}
  onCancel={() => (confirmGroups = false)}
/>
