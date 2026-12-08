<script lang="ts">
  /** The seating plans of a course (issue #389, docs/dev/participation.md): named plans (one active), each on a room's tables (`RoomEditor`, opened from here), students placed by tap-to-pick then tap-to-place, a warning for a student seated twice, and seats for today only. Plans without a room are linked to one on opening. Saves itself onto the re-read course (`courseRepository.update`); opened through `open`. */
  import { faTableCells } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, ConfirmDialog, Field, Modal, SaveStatus, Select, Switch, TextInput, actionIcons, controlCompactClass } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { CourseRecord, SeatingPlan } from "#lib/db/schema";
  import { fetchRooms, matchRoom, newRoom, saveRoom, type Room } from "#lib/participation/rooms";
  import { MAX_PLANS, applyRoom, cellKey, doubleSeated, dropPick, effectiveSeats, keepStudents, mergePlans, newPlan, pruneDayChange, withDayChange, type SeatPick, type Seats } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { createAutosave } from "#lib/utils/autosave";
  import RoomEditor from "./RoomEditor.svelte";
  import SeatGrid from "./SeatGrid.svelte";

  interface Props {
    course: CourseRecord;
    /** The course's students in class-list order. */
    members: readonly CourseMember[];
    key: CryptoKey | null;
    onSaved: (course: CourseRecord) => void;
    /** The room library changed (a room saved, created or deleted here). */
    onRooms?: (rooms: Room[]) => void;
  }

  let { course, members, key, onSaved, onRooms }: Props = $props();

  /** The day the editor was opened on; the one-day change is edited for it. */
  let day = $state(today());
  let isOpen = $state(false);
  let closing = $state(false);
  let plans = $state<SeatingPlan[]>([]);
  /** The plans as last read or saved: a save only replaces the ones changed since, never plans edited elsewhere meanwhile. */
  let opened: SeatingPlan[] = [];
  let rooms = $state.raw<Room[]>([]);
  let activeId = $state<string | undefined>(undefined);
  let editId = $state("");
  /** The picked student stays in their seat until placed, so closing with a pick loses nothing. */
  let picked = $state<SeatPick | null>(null);
  let dayOnly = $state(false);
  let deleting = $state(false);
  let error = $state("");
  let roomEditor: ReturnType<typeof RoomEditor> | undefined = $state();
  /** A new room is put under the edited plan only when it was made for it (the plan had no room). */
  let linkNewRoom = false;

  const autosave = createAutosave({ run: save });

  let plan = $derived(plans.find((p) => p.id === editId));
  let room = $derived(plan ? roomOf(plan) : undefined);
  let seats = $derived(plan ? seatsOf(plan) : {});
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let seated = $derived(new Set(Object.values(seats)));
  /** Unseated students first, each group in class-list order. */
  let pickList = $derived([...members.filter((m) => !seated.has(m.student.id)), ...members.filter((m) => seated.has(m.student.id))]);
  let twice = $derived([...doubleSeated(seats)].map((id) => names.get(id) ?? "").filter(Boolean));

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const planName = (n: number) => $t("participation.editor.planName", { n });

  function roomOf(p: SeatingPlan): Room | undefined {
    return p.roomId ? rooms.find((r) => r.id === p.roomId) : undefined;
  }

  /** Opens the editor on the course's plans, each on its room's current tables. A course without plans starts one on the newest room (stored with the first change), or asks for a room first. */
  export async function open(): Promise<void> {
    plans = structuredClone($state.snapshot(course.seatingPlans ?? []));
    opened = structuredClone($state.snapshot(plans));
    // Students who left the course give up their seats.
    plans = keepStudents(plans, new Set(members.map((m) => m.student.id)));
    day = today();
    picked = null;
    dayOnly = false;
    error = "";
    let linked = false;
    try {
      rooms = await fetchRooms();
      linked = await linkRooms();
    } catch (err) {
      error = errorText(err);
    }
    plans = plans.map((p) => applyRoom(p, roomOf(p)));
    if (!plans.length && rooms.length) plans = [newPlan(planName(1), rooms[rooms.length - 1])];
    activeId = course.activeSeatingPlanId ?? plans[0]?.id;
    editId = plans.some((p) => p.id === activeId) ? (activeId ?? "") : (plans[0]?.id ?? "");
    isOpen = true;
    if (linked) autosave.schedule();
    if (!plans.length && !error) newRoomFor();
  }

  /** Links every plan without a known room to the room with the same tables, or to a new one named after the course and plan. */
  async function linkRooms(): Promise<boolean> {
    let changed = false;
    const next: SeatingPlan[] = [];
    for (const p of plans) {
      if (roomOf(p)) {
        next.push(p);
        continue;
      }
      let match = matchRoom(p, rooms);
      if (!match) {
        match = await saveRoom(newRoom(`${course.title} · ${p.name}`.slice(0, 60), p));
        rooms = [...rooms, match];
      }
      next.push({ ...p, roomId: match.id });
      changed = true;
    }
    plans = next;
    if (changed) onRooms?.(rooms);
    return changed;
  }

  async function save() {
    const now = today();
    day = now;
    const local = $state.snapshot(plans);
    const ids = new Set(members.map((m) => m.student.id));
    const saved = await courseRepository.update(course, (stored) => {
      const merged = keepStudents(mergePlans(stored.seatingPlans ?? [], local, opened), ids).map((p) => pruneDayChange(p, now));
      const active = merged.some((p) => p.id === activeId) ? activeId : merged[0]?.id;
      return { ...stored, seatingPlans: merged, activeSeatingPlanId: active };
    }, key);
    opened = structuredClone(local);
    onSaved(saved);
  }

  async function close() {
    closing = true;
    try {
      if (autosave.busy) await autosave.flush();
    } finally {
      closing = false;
      isOpen = false;
    }
  }

  /** The seats being edited: today's day change in day mode, else the usual seats. */
  function seatsOf(p: SeatingPlan): Seats {
    return dayOnly ? effectiveSeats(p, day) : p.seats;
  }

  function replace(next: SeatingPlan) {
    plans = plans.map((p) => (p.id === next.id ? next : p));
    autosave.schedule();
  }

  function setSeats(p: SeatingPlan, next: Seats) {
    replace(dayOnly ? withDayChange(p, day, next) : { ...p, seats: next });
  }

  function addPlan() {
    if (plans.length >= MAX_PLANS) return;
    const base = (plan && roomOf(plan)) ?? rooms[rooms.length - 1];
    if (!base) return newRoomFor();
    const p = newPlan(planName(plans.length + 1), base);
    plans = [...plans, p];
    editId = p.id;
    picked = null;
    autosave.schedule();
  }

  function deletePlan() {
    deleting = false;
    plans = plans.filter((p) => p.id !== editId);
    if (activeId === editId) activeId = plans[0]?.id;
    editId = plans[0]?.id ?? "";
    picked = null;
    autosave.schedule();
  }

  function setActive() {
    activeId = editId;
    autosave.schedule();
  }

  /** Puts the plan on another room; seats at tables that room lacks are freed. */
  function setRoom(roomId: string) {
    const next = rooms.find((r) => r.id === roomId);
    if (plan && next) replace(applyRoom({ ...plan, roomId }, next));
    picked = null;
  }

  /** Opens a new room: empty, or a copy of the tables of a plan that has no room, which then moves onto it. */
  function newRoomFor(copyTables = false) {
    linkNewRoom = copyTables;
    const name = $t("participation.rooms.defaultName", { n: rooms.length + 1 });
    void roomEditor?.open(newRoom(name, copyTables && plan ? plan : undefined), { isNew: true });
  }

  /** Edits the plan's room; the plan's last edits are saved first, so the room editor counts their seats. */
  async function editTables() {
    if (!plan) return;
    if (!room) return newRoomFor(true);
    try {
      if (autosave.busy) await autosave.flush();
    } catch {
      // The save status shows the failure; the warnings then read the stored seats.
    }
    void roomEditor?.open(room, { planId: plan.id });
  }

  function roomSaved(saved: Room) {
    const known = rooms.some((r) => r.id === saved.id);
    rooms = known ? rooms.map((r) => (r.id === saved.id ? saved : r)) : [...rooms, saved];
    onRooms?.(rooms);
    if (!plans.length) {
      const p = newPlan(planName(1), saved);
      plans = [p];
      editId = p.id;
      activeId = p.id;
    } else if (!known && linkNewRoom && plan) {
      plans = plans.map((p) => (p.id === plan?.id ? applyRoom({ ...p, roomId: saved.id }, saved) : p));
    } else {
      plans = plans.map((p) => (p.roomId === saved.id ? applyRoom(p, saved) : p));
    }
    picked = null;
    autosave.schedule();
  }

  /** Plans on a deleted room keep their copy of its tables. */
  function roomDeleted(roomId: string) {
    rooms = rooms.filter((r) => r.id !== roomId);
    onRooms?.(rooms);
    plans = plans.map((p) => (p.roomId === roomId ? unlinked(p) : p));
    autosave.schedule();
  }

  function unlinked(p: SeatingPlan): SeatingPlan {
    const { roomId: _gone, ...rest } = p;
    return rest;
  }

  function clearDayChange() {
    if (!plan) return;
    const { dayChange: _today, ...usual } = plan;
    replace(usual);
  }

  /** Drops the pick on a table (`dropPick`), or picks up whoever sits there. */
  function tapCell(c: number, r: number) {
    if (!plan) return;
    const cell = cellKey(c, r);
    if (!plan.cells.includes(cell)) return;
    const current = seatsOf(plan);
    if (picked) {
      const result = dropPick(current, cell, picked);
      if (result.seats !== current) setSeats(plan, result.seats);
      picked = result.pick;
    } else if (current[cell]) {
      picked = { id: current[cell], from: cell };
    }
  }
</script>

{#if isOpen}
  <Modal open size="full" tall title={$t("participation.editor.title")} {error} {closing} onClose={close}>
    {#snippet status()}<SaveStatus status={$autosave} />{/snippet}
    <div class="flex flex-col gap-3 @md:h-full @md:min-h-0">
      <div class="flex flex-wrap items-end gap-2">
        <Field compact label={$t("participation.editor.plan")} class="min-w-36 flex-1 @md:w-48 @md:flex-none">
          {#snippet children({ id })}
            <Select {id} size="sm" bind:value={editId} onchange={() => (picked = null)}>
              {#each plans as p (p.id)}<option value={p.id}>{p.name}{p.id === activeId ? ` (${$t("participation.editor.active")})` : ""}</option>{/each}
            </Select>
          {/snippet}
        </Field>
        {#if plan}
          <Field compact label={$t("participation.editor.name")} class="min-w-36 flex-1 @md:w-48 @md:flex-none">
            {#snippet children({ id })}<TextInput {id} bind:value={plan.name} maxlength={60} class={controlCompactClass} oninput={() => autosave.schedule()} />{/snippet}
          </Field>
          {#if plan.id === activeId}
            <Badge severity="success">{$t("participation.editor.active")}</Badge>
          {:else}
            <Button size="sm" variant="outlined" onClick={setActive}>{$t("participation.editor.setActive")}</Button>
          {/if}
        {/if}
        <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.add} disabled={plans.length >= MAX_PLANS} title={plans.length >= MAX_PLANS ? $t("participation.editor.maxPlans", { max: MAX_PLANS }) : undefined} onClick={addPlan}>{$t("participation.editor.add")}</Button>
        {#if plan}<Button size="sm" variant="text" severity="danger" icon={actionIcons.delete} onClick={() => (deleting = true)}>{$t("participation.editor.delete")}</Button>{/if}
      </div>

      {#if plan}
        <div class="flex flex-wrap items-end gap-2">
          <Field compact label={$t("participation.editor.room")} class="min-w-36 flex-1 @md:w-56 @md:flex-none">
            {#snippet children({ id })}
              <Select {id} size="sm" value={room?.id ?? ""} onchange={(e) => setRoom(e.currentTarget.value)}>
                {#if !room}<option value="">{$t("participation.editor.noRoom")}</option>{/if}
                {#each rooms as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
              </Select>
            {/snippet}
          </Field>
          <Button size="sm" variant="outlined" severity="secondary" icon={faTableCells} onClick={() => void editTables()}>{$t("participation.editor.editTables")}</Button>
          <Button size="sm" variant="text" severity="secondary" icon={actionIcons.add} onClick={() => newRoomFor()}>{$t("participation.editor.newRoom")}</Button>
          <Switch bind:checked={dayOnly} label={$t("participation.editor.dayOnly")} onChange={() => (picked = null)} />
          {#if dayOnly && plan.dayChange?.date === day}<Button size="sm" variant="text" onClick={clearDayChange}>{$t("participation.editor.usualSeats")}</Button>{/if}
        </div>
        {#if !plan.cells.length}
          <Alert severity="info">{$t("participation.editor.noTables")}</Alert>
        {:else}
          <p class="m-0 text-sm text-muted" aria-live="polite">
            {#if picked}{$t("participation.editor.placeHint", { name: names.get(picked.id) ?? "" })}
            {:else}{$t("participation.editor.pickHint")}{/if}
          </p>
        {/if}
        {#if dayOnly}<Alert severity="info">{$t("participation.editor.dayOnlyNote")}</Alert>{/if}
        {#if twice.length}<Alert severity="warning">{$t("participation.editor.twice", { names: twice.join(", ") })}</Alert>{/if}

        <div class="grid grid-cols-1 gap-3 @md:min-h-0 @md:flex-1 @md:grid-cols-[minmax(0,1fr)_14rem]">
          <SeatGrid grid={plan} mode="seats" label={plan.name} {seats} {names} pickedCell={picked?.from} class="@md:min-h-0 @md:overflow-y-auto" onTap={tapCell} />
          <ul class="order-first m-0 flex list-none flex-wrap gap-1 p-0 @md:order-none @md:min-h-0 @md:flex-col @md:flex-nowrap @md:overflow-y-auto" aria-label={$t("participation.editor.students")}>
            {#each pickList as m (m.student.id)}
              {@const id = m.student.id}
              <li class="max-w-full @md:w-full">
                <Button size="sm" variant="outlined" class="max-w-full @md:w-full" severity="secondary" pressed={picked?.id === id && picked.from === null} onClick={() => (picked = picked?.id === id && picked.from === null ? null : { id, from: null })}>
                  <span class="min-w-0 flex-1 truncate text-start">{m.student.studentName}</span>
                  {#if seated.has(id)}<span class="text-xs text-muted">{$t("participation.editor.seated")}</span>{/if}
                </Button>
              </li>
            {/each}
          </ul>
        </div>
      {:else}
        <p class="m-0 text-muted">{$t("participation.editor.noPlan")}</p>
        <div><Button size="sm" icon={actionIcons.add} onClick={() => newRoomFor()}>{$t("participation.editor.newRoom")}</Button></div>
      {/if}
    </div>
  </Modal>
{/if}
<ConfirmDialog
  open={deleting}
  title={$t("participation.editor.deleteTitle")}
  message={$t("participation.editor.deleteMessage", { name: plan?.name ?? "" })}
  confirmText={$t("participation.editor.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={deletePlan}
  onCancel={() => (deleting = false)}
/>
<RoomEditor bind:this={roomEditor} {key} courseId={course.id} {names} onSaved={roomSaved} onDeleted={roomDeleted} />
