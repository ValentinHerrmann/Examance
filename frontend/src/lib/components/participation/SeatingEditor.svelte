<script lang="ts">
  /** The seating plans of a course (issue #389, docs/dev/participation.md): named plans (one active) in a bar on top, then two tabs. Seats: students placed by tap-to-pick then tap-to-place, a warning for a student seated twice, seats for today only, export. Room: the plan's room and its tables (`RoomForm`), or a new room. Plans without a room are linked to one on opening. Seats save themselves onto the re-read course (`courseRepository.update`), rooms through Save; opened through `open`. */
  import { faChair, faDownload, faTableCells } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, ConfirmDialog, Field, Modal, SaveStatus, Select, Switch, Tabs, TextInput, actionIcons, controlCompactClass } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { CourseRecord, SeatingPlan } from "#lib/db/schema";
  import { matchRoom, newRoom, type Room } from "#lib/participation/rooms";
  import { fetchRooms, saveRoom } from "#lib/participation/roomsApi";
  import { MAX_PLANS, applyRoom, cellKey, doubleSeated, dropPick, effectiveSeats, keepStudents, mergePlans, newPlan, pruneDayChange, withDayChange, type SeatPick, type Seats } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { createAutosave } from "#lib/utils/autosave";
  import RoomForm from "./RoomForm.svelte";
  import SeatGrid from "./SeatGrid.svelte";

  interface Props {
    course: CourseRecord;
    /** The course's students in class-list order. */
    members: readonly CourseMember[];
    key: CryptoKey | null;
    onSaved: (course: CourseRecord) => void;
    /** The room library changed (a room saved, created or deleted here). */
    onRooms?: (rooms: Room[]) => void;
    /** Opens the export of the plan as shown (its room's tables). */
    onExport?: (plan: SeatingPlan) => void;
  }

  let { course, members, key, onSaved, onRooms, onExport }: Props = $props();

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
  let tab = $state<"seats" | "room">("seats");
  /** A new room drafted in the Room tab ("+ New room"); saved, the plan moves onto it. */
  let creating = $state.raw<Room | null>(null);
  /** Unsaved changes in the Room tab's form. */
  let roomDirty = $state(false);
  /** A step that would drop the room form's changes, waiting for the discard confirm. */
  let pending = $state<(() => void) | null>(null);
  /** Remounts the room form after its room was saved or replaced. */
  let formKey = $state(0);
  /** The picked student stays in their seat until placed, so closing with a pick loses nothing. */
  let picked = $state<SeatPick | null>(null);
  let dayOnly = $state(false);
  let deleting = $state(false);
  let error = $state("");

  const autosave = createAutosave({ run: save });
  const NEW_ROOM = "+new";

  let plan = $derived(plans.find((p) => p.id === editId));
  let room = $derived(plan ? roomOf(plan) : undefined);
  let seats = $derived(plan ? seatsOf(plan) : {});
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let seated = $derived(new Set(Object.values(seats)));
  /** Unseated students first, each group in class-list order. */
  let pickList = $derived([...members.filter((m) => !seated.has(m.student.id)), ...members.filter((m) => seated.has(m.student.id))]);
  let twice = $derived([...doubleSeated(seats)].map((id) => names.get(id) ?? "").filter(Boolean));
  /** The Room tab edits the plan's room; a plan without one (or no plan) drafts a new room, from the plan's tables if it has any. */
  let formIsNew = $derived(!!creating || !room);
  let formMount = $derived(`${formKey}:${editId}:${creating?.id ?? room?.id ?? "none"}`);
  let tabs = $derived([
    { id: "seats", label: $t("participation.editor.seatsTab"), icon: faChair },
    { id: "room", label: $t("participation.editor.roomTab"), icon: faTableCells },
  ]);

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const planName = (n: number) => $t("participation.editor.planName", { n });
  const roomName = () => $t("participation.rooms.defaultName", { n: rooms.length + 1 });

  function roomOf(p: SeatingPlan): Room | undefined {
    return p.roomId ? rooms.find((r) => r.id === p.roomId) : undefined;
  }

  /** The room the form starts on, read when it mounts. */
  function formRoom(): Room {
    return creating ?? room ?? newRoom(roomName(), plan?.cells.length ? plan : undefined);
  }

  /** Runs *step* now, or after the teacher agreed to drop the room form's changes. */
  function guarded(step: () => void) {
    if (tab === "room" && roomDirty) pending = step;
    else step();
  }

  function discardAndGo() {
    const step = pending;
    pending = null;
    roomDirty = false;
    creating = null;
    formKey++;
    step?.();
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
    tab = "seats";
    creating = null;
    roomDirty = false;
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
    if (!plans.length && !error) tab = "room";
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

  /** Switches tabs; the Room tab counts the stored seats, so the plan's last edits are saved first. */
  async function showTab(next: string) {
    if (next === tab) return;
    if (next === "seats") return guarded(() => {
      tab = "seats";
      creating = null;
    });
    try {
      if (autosave.busy) await autosave.flush();
    } catch {
      // The save status shows the failure; the warnings then read the stored seats.
    }
    tab = "room";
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

  /** A new plan on the current plan's room (or the newest); without any room the Room tab drafts one first. */
  function addPlan() {
    if (plans.length >= MAX_PLANS) return;
    const base = (plan && roomOf(plan)) ?? rooms[rooms.length - 1];
    if (!base) return guarded(() => {
      tab = "room";
      creating = newRoom(roomName());
    });
    guarded(() => {
      const p = newPlan(planName(plans.length + 1), base);
      plans = [...plans, p];
      editId = p.id;
      picked = null;
      creating = null;
      tab = "seats";
      autosave.schedule();
    });
  }

  function choosePlan(id: string) {
    guarded(() => {
      editId = id;
      picked = null;
      creating = null;
    });
  }

  function deletePlan() {
    deleting = false;
    plans = plans.filter((p) => p.id !== editId);
    if (activeId === editId) activeId = plans[0]?.id;
    editId = plans[0]?.id ?? "";
    picked = null;
    creating = null;
    roomDirty = false;
    autosave.schedule();
  }

  function setActive() {
    activeId = editId;
    autosave.schedule();
  }

  /** The Room tab's room choice: another room for the plan (seats at tables it lacks are freed), or a new room draft. */
  function chooseRoom(value: string) {
    guarded(() => {
      if (value === NEW_ROOM) {
        creating = newRoom(roomName());
        return;
      }
      creating = null;
      const next = rooms.find((r) => r.id === value);
      if (plan && next) replace(applyRoom({ ...plan, roomId: value }, next));
      picked = null;
    });
  }

  /** A saved room: plans on it take its tables; a new room (or the first one) becomes the edited plan's room. */
  function roomSaved(saved: Room) {
    const known = rooms.some((r) => r.id === saved.id);
    rooms = known ? rooms.map((r) => (r.id === saved.id ? saved : r)) : [...rooms, saved];
    onRooms?.(rooms);
    if (!plans.length) {
      const p = newPlan(planName(1), saved);
      plans = [p];
      editId = p.id;
      activeId = p.id;
    } else if (!known && plan) {
      plans = plans.map((p) => (p.id === plan?.id ? applyRoom({ ...p, roomId: saved.id }, saved) : p));
    } else {
      plans = plans.map((p) => (p.roomId === saved.id ? applyRoom(p, saved) : p));
    }
    creating = null;
    roomDirty = false;
    formKey++;
    picked = null;
    // A new room is set up to seat students in it next.
    if (!known) tab = "seats";
    autosave.schedule();
  }

  /** Plans on a deleted room keep their copy of its tables. */
  function roomDeleted(roomId: string) {
    rooms = rooms.filter((r) => r.id !== roomId);
    onRooms?.(rooms);
    plans = plans.map((p) => (p.roomId === roomId ? unlinked(p) : p));
    roomDirty = false;
    formKey++;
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
  <Modal open size="full" tall title={$t("participation.editor.title")} {error} {closing} onClose={() => guarded(() => void close())}>
    {#snippet status()}<SaveStatus status={$autosave} />{/snippet}
    <div class="flex flex-col gap-3 @md:h-full @md:min-h-0">
      <div class="flex flex-wrap items-end gap-2">
        {#if plans.length}
          <Field compact label={$t("participation.editor.plan")} class="min-w-36 flex-1 @md:w-48 @md:flex-none">
            {#snippet children({ id })}
              <Select {id} size="sm" value={editId} onchange={(e) => { const next = e.currentTarget.value; e.currentTarget.value = editId; choosePlan(next); }}>
                {#each plans as p (p.id)}<option value={p.id}>{p.name}{p.id === activeId ? ` (${$t("participation.editor.active")})` : ""}</option>{/each}
              </Select>
            {/snippet}
          </Field>
        {/if}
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

      <Tabs items={tabs} value={tab} label={$t("participation.editor.tabsLabel")} onChange={(id) => void showTab(id)} />

      {#if tab === "seats"}
        {#if plan}
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm text-muted">{$t("participation.editor.inRoom", { room: room?.name ?? $t("participation.editor.noRoom") })}</span>
            <Switch bind:checked={dayOnly} label={$t("participation.editor.dayOnly")} onChange={() => (picked = null)} />
            {#if dayOnly && plan.dayChange?.date === day}<Button size="sm" variant="text" onClick={clearDayChange}>{$t("participation.editor.usualSeats")}</Button>{/if}
            {#if onExport && plan.cells.length}<Button size="sm" variant="outlined" severity="secondary" icon={faDownload} class="ms-auto" onClick={() => plan && onExport?.($state.snapshot(plan))}>{$t("participation.export.open")}</Button>{/if}
          </div>
          {#if !plan.cells.length}
            <Alert severity="info">
              <p class="m-0">{$t("participation.editor.noTables")}</p>
              <Button size="sm" variant="outlined" icon={faTableCells} class="mt-2" onClick={() => void showTab("room")}>{$t("participation.editor.setUpTables")}</Button>
            </Alert>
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
          <div><Button size="sm" icon={faTableCells} onClick={() => void showTab("room")}>{$t("participation.editor.setUpTables")}</Button></div>
        {/if}
      {:else}
        {#if plan || rooms.length}
          <Field compact label={$t("participation.editor.room")} class="w-full @md:w-72">
            {#snippet children({ id })}
              <Select {id} size="sm" value={creating ? NEW_ROOM : (room?.id ?? "")} onchange={(e) => { const next = e.currentTarget.value; e.currentTarget.value = creating ? NEW_ROOM : (room?.id ?? ""); chooseRoom(next); }}>
                {#if !room && !creating}<option value="">{$t("participation.editor.noRoom")}</option>{/if}
                {#each rooms as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
                <option value={NEW_ROOM}>{$t("participation.editor.newRoomOption")}</option>
              </Select>
            {/snippet}
          </Field>
        {/if}
        {#if formIsNew}<p class="m-0 text-sm text-muted">{plan ? $t("participation.editor.newRoomHint") : $t("participation.editor.firstRoomHint")}</p>{/if}
        {#key formMount}
          <RoomForm
            {key}
            room={formRoom()}
            isNew={formIsNew}
            planId={plan?.id}
            courseId={course.id}
            {names}
            class="@md:min-h-0 @md:flex-1"
            onSaved={roomSaved}
            onDeleted={roomDeleted}
            onCancel={creating ? () => (creating = null) : undefined}
            onDirty={(d) => (roomDirty = d)}
          />
        {/key}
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
<ConfirmDialog
  open={!!pending}
  title={$t("participation.editor.discardTitle")}
  message={$t("participation.editor.discardMessage")}
  confirmText={$t("participation.editor.discard")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={discardAndGo}
  onCancel={() => (pending = null)}
/>
