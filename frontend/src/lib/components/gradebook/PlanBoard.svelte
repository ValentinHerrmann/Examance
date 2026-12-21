<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** The one group editor of the gradebook (issues #375, #387, #430): groups as cards beside the students (seating plan or list); students are dragged (mouse, touch, pen, keyboard) or picked by tap and placed onto a group, onto "New group" for a group of their own, or back to the students. With `schedule` it is the plan of a presentation or project: every group has its order, date and topic, and students in no group present alone. Groups also come from and go to Artemis team files. */
  import type { Snippet } from "svelte";
  import { get } from "svelte/store";
  import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor } from "@dnd-kit/svelte";
  import { Accessibility, PointerActivationConstraints, type DragDropManagerInput, type DragEndEvent, type DragOverEvent, type DragStartEvent, type Draggable, type Droppable } from "@dnd-kit/dom";
  import { faFileExport, faFileImport, faPlus, faShuffle } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Button, ConfirmDialog, Menu, MenuItem, Popover, Select, TextInput } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import { ArtemisTeamsError, matchArtemisTeams, parseArtemisTeams, type ArtemisTeamsMatch, type TeamStudent } from "#lib/gradebook/artemisTeams";
  import { saveArtemisLogins } from "#lib/gradebook/gradebookData";
  import { addGroup, groupNumbers, makeGroups, moveSlotTo, moveStudent, planDrop, planRows, removeGroup, scheduleOrder, setSlot, shuffled, uniqueTeamName, withTeams, type PlanRow, type SheetPlan } from "#lib/gradebook/sheetPlan";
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
    /** Big type for a projector (#430, `PlanProjector`): the toolbar keeps only "Add group" and "Make groups"; everything stays editable. */
    presentation?: boolean;
    /** The course's active seating plan, the students' default view. */
    seating?: SeatingPlan;
    /** Nicknames on seats, by student id. */
    seatNames?: Record<string, string>;
    /** Offers the Artemis export too; the sheet use page has it in its header's print menu instead. */
    artemisExport?: boolean;
    /** The end of the toolbar row, e.g. the projector button and the save status. */
    toolbarEnd?: Snippet;
  }

  let { plan, members, onChange, schedule = false, exportName = "", courseId = "", readonly = false, presentation = false, seating, seatNames, artemisExport = false, toolbarEnd }: Props = $props();

  let ids = $derived(members.map((m) => m.student.id));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  /** By date, undated first, as every tab shows the plan. */
  let rows = $derived(scheduleOrder(planRows(plan, ids), { undatedFirst: true }));
  /** The groups, numbered; students alone have no card. */
  let cards = $derived(rows.flatMap((row) => (row.team ? [row as PlanRow & { team: NonNullable<PlanRow["team"]> }] : [])).map((row, i) => ({ row, number: i + 1 })));
  let numbers = $derived(groupNumbers(rows));
  /** A chip picked for placing by tap or Enter. */
  let picked = $state<string | null>(null);
  let groupSize = $state("3");
  let groupOrder = $state<"list" | "random">("list");
  let building = $state(false);
  let confirmGroups = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let preview = $state.raw<ArtemisTeamsMatch | null>(null);
  let fileError = $state("");
  let exporter: ReturnType<typeof ArtemisExport> | undefined = $state();
  /** Logins learned by an import here, before the members are loaded again. */
  let learned = $state.raw<ReadonlyMap<string, string>>(new Map());
  let students = $derived<TeamStudent[]>(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "", login: learned.get(m.student.id) ?? m.student.artemisLogin })));

  const nameOf = (id: string) => names.get(id) ?? "";
  /** Every change is stored in date order, so a new date moves its group at once. */
  const change = (next: SheetPlan) => {
    picked = null;
    onChange(schedule ? { teams: next.teams, schedule: scheduleOrder(planRows(next, ids), { undatedFirst: true }).map((r) => r.slot) } : next);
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
    building = false;
    const size = Number.parseInt(groupSize, 10);
    if (Number.isNaN(size) || size < 1) return;
    change(makeGroups(groupOrder === "random" ? shuffled(ids) : ids, size, (n) => translate("gradebook.teams.name", { n })));
  }

  /** A student onto a group, onto "New group" (a group of their own) or back to the students; a card onto another card's place. */
  function dragEnd(event: DragEndEvent) {
    const { source, target } = event.operation;
    if (event.canceled || !source || !target) return;
    const drop = planDrop({ id: String(source.id), type: source.type === undefined ? undefined : String(source.type), data: source.data ?? {} }, { id: String(target.id), data: target.data ?? {} });
    if (drop?.kind === "place") place(drop.studentId, drop.teamId);
    else if (drop?.kind === "new") newGroup(drop.studentId);
    else if (drop?.kind === "move") change(moveSlotTo(plan, ids, drop.slotId, drop.targetId));
  }

  /** An empty group, or a group of one named after the student. */
  const groupNameOf = (sid: string) => (nameOf(sid) ? uniqueTeamName(nameOf(sid), plan.teams) : nextName());
  const newGroup = (sid?: string) => change(sid ? addGroup(plan, ids, groupNameOf(sid), undefined, [sid]) : addGroup(plan, ids, nextName()));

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
            // In the projector view the browser keeps Escape to leave fullscreen, so cancelling there is a drop outside.
            screenReaderInstructions: { draggable: translate(presentation ? "gradebook.plan.dnd.instructionsProjector" : "gradebook.plan.dnd.instructions") },
            announcements: {
              dragstart: ({ operation }: DragStartEvent) => translate("gradebook.plan.dnd.pickedUp", { name: labelOf(operation.source) }),
              dragover: ({ operation }: DragOverEvent) => (operation.target ? translate("gradebook.plan.dnd.over", { name: labelOf(operation.source), target: labelOf(operation.target) }) : undefined),
              dragend: ({ operation, canceled }: DragEndEvent) =>
                canceled || !operation.target ? translate("gradebook.plan.dnd.canceled", { name: labelOf(operation.source) }) : translate("gradebook.plan.dnd.dropped", { name: labelOf(operation.source), target: labelOf(operation.target) }),
            },
          })
        : p,
    );
  /** Touch and pen drag at once, not after a 250 ms hold (iPad: a quick swipe scrolled); 4 px keeps a tap the pick. Enter stays the pick (`PlanChip`), so only Space starts and ends a keyboard drag. */
  const sensors = [
    PointerSensor.configure({
      activationConstraints: (event: PointerEvent) => (event.pointerType === "mouse" ? [new PointerActivationConstraints.Delay({ value: 200, tolerance: 10 }), new PointerActivationConstraints.Distance({ value: 5 })] : [new PointerActivationConstraints.Distance({ value: 4 })]),
    }),
    KeyboardSensor.configure({ keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Tab"], up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"] } }),
  ];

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
    saveArtemisLogins(members, logins, get(sessionStore).sessionKey).catch((err: unknown) => (fileError = errorText(err)));
  }

  /** The cards by day; the undated day comes first and, while editing, always, since "New group" and new groups sit there. */
  let days = $derived.by(() => {
    const out: { date: string; cards: typeof cards }[] = readonly ? [] : [{ date: "", cards: [] }];
    for (const card of cards) {
      const date = schedule ? (card.row.slot.date ?? "") : "";
      if (out.at(-1)?.date === date) out.at(-1)?.cards.push(card);
      else out.push({ date, cards: [card] });
    }
    return out;
  });
  /** A card's neighbour on its own day; the menu moves only within a day, a drag onto another day reschedules. */
  const neighbour = (day: (typeof days)[number], i: number, step: -1 | 1) => day.cards[i + step]?.row.slot.id;
  function shift(day: (typeof days)[number], i: number, step: -1 | 1) {
    const other = neighbour(day, i, step);
    const own = day.cards[i].row.slot.id;
    if (other) change(moveSlotTo(plan, ids, own, other));
  }

  /** Card and seat sizes in rem: two cards side by side, the students beside them while each seat keeps SEAT_MIN, else below. */
  const SEAT_MIN = 2.5;
  let card = $derived(presentation ? 22 : 16);
  let cardsWidth = $derived(2 * card + 0.75);
  let poolMin = $derived(Math.max(14, (seating?.cols ?? 0) * SEAT_MIN + 2));
  let width = $state(0);
  /** The root font size, so rem widths compare with the measured pixels; re-read on every resize, as a changed browser text size reflows. */
  let rem = $derived.by(() => (width === 0 || typeof document === "undefined" ? 16 : Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16));
  let side = $derived(width >= (cardsWidth + 1 + poolMin) * rem);
  let gridStyle = $derived(side ? `grid-template-columns: repeat(2, ${card}rem)` : `grid-template-columns: repeat(auto-fill, minmax(min(100%, ${card}rem), 1fr))`);
</script>

<div class="flex flex-col gap-3" bind:clientWidth={width}>
  <div class="flex flex-wrap items-center gap-2">
    {#if !readonly}
      <Button size={presentation ? "md" : "sm"} variant="outlined" icon={faPlus} onClick={() => newGroup()}>{$t("gradebook.teams.add")}</Button>
      <Popover bind:open={building} panelClass="flex flex-col gap-2 p-3">
        {#snippet trigger()}<Button size={presentation ? "md" : "sm"} variant="outlined" icon={faShuffle} onClick={() => (building = !building)}>{$t("gradebook.plan.build")}</Button>{/snippet}
        <div class="flex items-center gap-1">
          <span class="text-sm text-muted">{$t("gradebook.plan.makeGroups")}</span>
          <TextInput size="sm" class="w-14" inputmode="numeric" bind:value={groupSize} aria-label={$t("gradebook.plan.groupSize")} />
          <Select size="sm" class="w-32" bind:value={groupOrder} aria-label={$t("gradebook.plan.groupOrder")}>
            <option value="list">{$t("gradebook.plan.byList")}</option>
            <option value="random">{$t("gradebook.plan.random")}</option>
          </Select>
        </div>
        <Button size="sm" class="self-end" icon={faShuffle} onClick={askGroups}>{$t("gradebook.plan.build")}</Button>
      </Popover>
    {/if}
    {#if picked}<span class="{presentation ? 'text-lg' : 'text-sm'} text-accent" role="status">{$t("gradebook.plan.pickedHint", { name: nameOf(picked) })}</span>
      <Button size={presentation ? "md" : "sm"} variant="text" onClick={() => (picked = null)}>{$t("common.cancel")}</Button>{/if}
    <span class="flex-1"></span>
    {#if !readonly && !presentation}
      {#if artemisExport}
        <Menu label={$t("gradebook.teams.artemis.menu")} icon={faFileImport} align="end">
          {#snippet children({ close })}
            <MenuItem icon={faFileImport} onSelect={() => { close(); fileInput?.click(); }}>{$t("gradebook.teams.artemis.import")}</MenuItem>
            <MenuItem icon={faFileExport} disabled={!plan.teams.length} onSelect={() => { close(); exporter?.run(); }}>{$t("gradebook.teams.artemis.export")}</MenuItem>
          {/snippet}
        </Menu>
      {:else}
        <Button size="sm" variant="text" icon={faFileImport} onClick={() => fileInput?.click()}>{$t("gradebook.teams.artemis.import")}</Button>
      {/if}
      <input bind:this={fileInput} type="file" accept=".json,application/json" class="hidden" onchange={filePicked} />
    {/if}
    {@render toolbarEnd?.()}
  </div>
  {#if fileError}<p class="m-0 text-sm text-danger-fg" role="alert">{fileError}</p>{/if}

  <DragDropProvider {plugins} {sensors} onDragEnd={dragEnd}>
    <div class="grid min-w-0 items-start gap-4" style={side ? `grid-template-columns: ${cardsWidth}rem minmax(0, 1fr)` : undefined}>
      <div class="flex min-w-0 flex-col gap-3">
        {#each days as day, d (d)}
          {#if schedule}
            <h3 class="m-0 font-semibold tracking-wide text-muted uppercase {presentation ? 'text-lg' : 'text-xs'}">{day.date ? $fmt.date(day.date) : $t("gradebook.plan.undated")}</h3>
          {/if}
          <div class="grid gap-3" style={gridStyle}>
            {#if !readonly && d === 0}<NewGroupCard large={presentation} {picked} onAdd={newGroup} />{/if}
            {#each day.cards as { row, number }, i (row.slot.id)}
              <PlanCard
                {row}
                {number}
                {schedule}
                {readonly}
                large={presentation}
                {picked}
                canMoveUp={!!neighbour(day, i, -1)}
                canMoveDown={!!neighbour(day, i, 1)}
                {nameOf}
                onPick={(sid) => (picked = sid)}
                onPlace={(sid) => place(sid, row.team.id)}
                onRemoveMember={(sid) => place(sid, null)}
                onSlot={(c) => change(setSlot(plan, ids, row.slot.id, c.name === "" ? { ...c, name: nextName() } : c))}
                onMove={(step) => shift(day, i, step)}
                onRemove={() => change(removeGroup(plan, ids, row.team.id))}
              />
            {/each}
          </div>
        {/each}
      </div>
      <div class="min-w-0 {side ? 'sticky top-2' : ''}">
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
