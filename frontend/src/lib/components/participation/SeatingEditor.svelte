<script lang="ts">
  /** The seating plans of a course (issue #389, docs/dev/participation.md "Editor"): named plans (one active) in a bar on top, then two tabs. Seats: students placed by tap-to-pick then tap-to-place, names on seats (nicknames), a warning for a student seated twice, seats for today only, export. Room: the plan's room, changed only through "Change room" with a warning, and its tables (`RoomForm`, saved on its own). Plans and seat names are a draft until Save; picking and renaming are separate steps (`NameDialog`). Plans without a room are linked to one on opening. Opened through `open`. */
  import { faChair, faDownload, faTableCells } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, ConfirmDialog, Field, Modal, Select, Switch, Tabs, actionIcons } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { CourseRecord, SeatingPlan } from "#lib/db/schema";
  import { matchRoom, newRoom, type Room } from "#lib/participation/rooms";
  import { fetchRooms, saveRoom } from "#lib/participation/roomsApi";
  import {
    MAX_PLANS,
    applyRoom,
    cellKey,
    doubleSeated,
    dropPick,
    effectiveSeats,
    freedStudents,
    keepStudents,
    mergePlans,
    mergeSeatNames,
    newPlan,
    pruneDayChange,
    withDayChange,
    type SeatNames,
    type SeatPick,
    type Seats,
  } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import NameDialog from "./NameDialog.svelte";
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
    /** Opens the export of the plan as shown (its room's tables), with the unsaved seat names. */
    onExport?: (plan: SeatingPlan, seatNames: SeatNames | undefined) => void;
  }

  let { course, members, key, onSaved, onRooms, onExport }: Props = $props();

  /** The day the editor was opened on; the one-day change is edited for it. */
  let day = $state(today());
  let isOpen = $state(false);
  let plans = $state<SeatingPlan[]>([]);
  /** The plans as last read or saved: a save only replaces the ones changed since, never plans edited elsewhere meanwhile. */
  let opened: SeatingPlan[] = [];
  let openedNames: SeatNames | undefined;
  /** The draft as prepared on opening (or last saved), for the unsaved-changes check. */
  let baseline = $state("");
  let seatNames = $state.raw<SeatNames | undefined>(undefined);
  let rooms = $state.raw<Room[]>([]);
  let activeId = $state<string | undefined>(undefined);
  let editId = $state("");
  let tab = $state<"seats" | "room">("seats");
  /** A new room drafted in the Room tab; saved, the plan moves onto it. */
  let creating = $state.raw<Room | null>(null);
  /** Unsaved changes in the Room tab's form. */
  let roomDirty = $state(false);
  /** A step that would drop unsaved changes, waiting for the discard confirm, and what it would drop. */
  let pending = $state<{ step: () => void; message: string } | null>(null);
  /** Remounts the room form after its room was saved or replaced. */
  let formKey = $state(0);
  /** The picked student stays in their seat until placed, so closing with a pick loses nothing. */
  let picked = $state<SeatPick | null>(null);
  let dayOnly = $state(false);
  let deleting = $state(false);
  /** The room chosen in the Change room dialog; null while it is closed. */
  let moveTo = $state<string | null>(null);
  /** The student whose seat name is being edited. */
  let naming = $state("");
  let busy = $state(false);
  let error = $state("");
  let planNamer: ReturnType<typeof NameDialog> | undefined = $state();
  let seatNamer: ReturnType<typeof NameDialog> | undefined = $state();

  let plan = $derived(plans.find((p) => p.id === editId));
  let room = $derived(plan ? roomOf(plan) : undefined);
  let seats = $derived(plan ? seatsOf(plan) : {});
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let seated = $derived(new Set(Object.values(seats)));
  /** Unseated students first, each group in class-list order. */
  let pickList = $derived([...members.filter((m) => !seated.has(m.student.id)), ...members.filter((m) => seated.has(m.student.id))]);
  let twice = $derived([...doubleSeated(seats)].map((id) => names.get(id) ?? "").filter(Boolean));
  let draftPlans = $derived($state.snapshot(plans));
  let dirty = $derived(stateOf() !== baseline);
  /** The Room tab edits the plan's room; a plan without one (or no plan) drafts a new room, from the plan's tables if it has any. */
  let formIsNew = $derived(!!creating || !room);
  let formMount = $derived(`${formKey}:${editId}:${creating?.id ?? room?.id ?? "none"}`);
  let otherRooms = $derived(rooms.filter((r) => r.id !== room?.id));
  let moveRoom = $derived(rooms.find((r) => r.id === moveTo));
  let moveLost = $derived(plan && moveRoom ? freedStudents(plan, moveRoom.cells).map((id) => names.get(id) ?? "?") : []);
  let tabs = $derived([
    { id: "seats", label: $t("participation.editor.seatsTab"), icon: faChair },
    { id: "room", label: $t("participation.editor.roomTab"), icon: faTableCells },
  ]);

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const planName = (n: number) => $t("participation.editor.planName", { n });
  const roomName = () => $t("participation.rooms.defaultName", { n: rooms.length + 1 });

  function stateOf(): string {
    return JSON.stringify([$state.snapshot(plans), activeId ?? null, seatNames ?? {}]);
  }

  function roomOf(p: SeatingPlan): Room | undefined {
    return p.roomId ? rooms.find((r) => r.id === p.roomId) : undefined;
  }

  /** The room the form starts on, read when it mounts. */
  function formRoom(): Room {
    return creating ?? room ?? newRoom(roomName(), plan?.cells.length ? plan : undefined);
  }

  /** Runs *step* now, or after the teacher agreed to drop the room form's changes. */
  function guarded(step: () => void) {
    if (tab === "room" && roomDirty) pending = { step, message: $t("participation.editor.discardRoom") };
    else step();
  }

  function discardAndGo() {
    const step = pending?.step;
    pending = null;
    roomDirty = false;
    creating = null;
    formKey++;
    step?.();
  }

  /** Closes, after asking when plans, seat names or the room form have unsaved changes. */
  function requestClose() {
    if (dirty || (tab === "room" && roomDirty)) pending = { step: () => (isOpen = false), message: $t("participation.editor.discardAll") };
    else isOpen = false;
  }

  /** Opens the editor on the course's plans, each on its room's current tables. A course without plans starts one on the newest room, or asks for a room first. */
  export async function open(): Promise<void> {
    plans = structuredClone($state.snapshot(course.seatingPlans ?? []));
    opened = structuredClone($state.snapshot(plans));
    openedNames = course.seatNames;
    seatNames = course.seatNames;
    // Students who left the course give up their seats.
    plans = keepStudents(plans, new Set(members.map((m) => m.student.id)));
    day = today();
    picked = null;
    dayOnly = false;
    error = "";
    tab = "seats";
    creating = null;
    roomDirty = false;
    pending = null;
    moveTo = null;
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
    baseline = stateOf();
    isOpen = true;
    if (!plans.length && !error) tab = "room";
    // A link to a room is kept at once, so it is never asked for again.
    if (linked) void persist().catch((err: unknown) => (error = errorText(err)));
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

  /** Writes the plans and seat names onto the re-read course: only what changed here replaces the stored copy. */
  async function persist() {
    const now = today();
    day = now;
    const local = $state.snapshot(plans);
    const names = seatNames;
    const ids = new Set(members.map((m) => m.student.id));
    const saved = await courseRepository.update(course, (stored) => {
      const merged = keepStudents(mergePlans(stored.seatingPlans ?? [], local, opened), ids).map((p) => pruneDayChange(p, now));
      const active = merged.some((p) => p.id === activeId) ? activeId : merged[0]?.id;
      return { ...stored, seatingPlans: merged, activeSeatingPlanId: active, seatNames: mergeSeatNames(stored.seatNames, names, openedNames, ids) };
    }, key);
    opened = structuredClone(local);
    openedNames = names;
    baseline = stateOf();
    onSaved(saved);
  }

  async function save() {
    busy = true;
    error = "";
    try {
      await persist();
      isOpen = false;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  function showTab(next: string) {
    if (next === tab) return;
    if (next === "seats") return guarded(() => {
      tab = "seats";
      creating = null;
    });
    tab = "room";
  }

  /** The seats being edited: today's day change in day mode, else the usual seats. */
  function seatsOf(p: SeatingPlan): Seats {
    return dayOnly ? effectiveSeats(p, day) : p.seats;
  }

  function replace(next: SeatingPlan) {
    plans = plans.map((p) => (p.id === next.id ? next : p));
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
    });
  }

  /** Another plan; every plan's changes stay in the draft, so nothing is asked. */
  function choosePlan(id: string) {
    editId = id;
    picked = null;
    creating = null;
    roomDirty = false;
  }

  function deletePlan() {
    deleting = false;
    plans = plans.filter((p) => p.id !== editId);
    if (activeId === editId) activeId = plans[0]?.id;
    editId = plans[0]?.id ?? "";
    picked = null;
    creating = null;
    roomDirty = false;
  }

  /** "New room" in the Room tab: a room draft the plan moves onto once saved. */
  function draftRoom() {
    guarded(() => {
      creating = newRoom(roomName());
    });
  }

  /** Moves the plan onto the room chosen in the Change room dialog (seats at tables it lacks are freed, as the dialog said). */
  function moveToRoom() {
    const next = moveRoom;
    moveTo = null;
    if (!plan || !next) return;
    guarded(() => {
      if (plan) replace(applyRoom({ ...plan, roomId: next.id }, next));
      creating = null;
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
  }

  /** Plans on a deleted room keep their copy of its tables. */
  function roomDeleted(roomId: string) {
    rooms = rooms.filter((r) => r.id !== roomId);
    onRooms?.(rooms);
    plans = plans.map((p) => (p.roomId === roomId ? unlinked(p) : p));
    roomDirty = false;
    formKey++;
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

  function setSeatName(name: string) {
    const { [naming]: _old, ...rest } = seatNames ?? {};
    const next = name ? { ...rest, [naming]: name } : rest;
    seatNames = Object.keys(next).length ? next : undefined;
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
  <Modal open size="full" tall title={$t("participation.editor.title")} {error} closeOnEscape={!busy} onClose={busy ? undefined : requestClose}>
    <div class="flex flex-col gap-3 @md:h-full @md:min-h-0">
      <div class="flex flex-wrap items-end gap-2">
        {#if plans.length}
          <Field compact label={$t("participation.editor.plan")} class="min-w-36 flex-1 @md:w-56 @md:flex-none">
            {#snippet children({ id })}
              <Select {id} size="sm" value={editId} onchange={(e) => choosePlan(e.currentTarget.value)}>
                {#each plans as p (p.id)}<option value={p.id}>{p.name}{p.id === activeId ? ` (${$t("participation.editor.active")})` : ""}</option>{/each}
              </Select>
            {/snippet}
          </Field>
        {/if}
        {#if plan}
          <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.edit} onClick={() => plan && planNamer?.open(plan.name)}>{$t("participation.editor.rename")}</Button>
          {#if plan.id === activeId}
            <Badge severity="success">{$t("participation.editor.active")}</Badge>
          {:else}
            <Button size="sm" variant="outlined" onClick={() => (activeId = editId)}>{$t("participation.editor.setActive")}</Button>
          {/if}
        {/if}
        <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.add} disabled={plans.length >= MAX_PLANS} title={plans.length >= MAX_PLANS ? $t("participation.editor.maxPlans", { max: MAX_PLANS }) : undefined} onClick={addPlan}>{$t("participation.editor.add")}</Button>
        {#if plan}<Button size="sm" variant="text" severity="danger" icon={actionIcons.delete} onClick={() => (deleting = true)}>{$t("participation.editor.delete")}</Button>{/if}
      </div>

      <Tabs items={tabs} value={tab} label={$t("participation.editor.tabsLabel")} onChange={showTab} />

      {#if tab === "seats"}
        {#if plan}
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm text-muted">{$t("participation.editor.inRoom", { room: room?.name ?? $t("participation.editor.noRoom") })}</span>
            <Switch bind:checked={dayOnly} label={$t("participation.editor.dayOnly")} onChange={() => (picked = null)} />
            {#if dayOnly && plan.dayChange?.date === day}<Button size="sm" variant="text" onClick={clearDayChange}>{$t("participation.editor.usualSeats")}</Button>{/if}
            {#if onExport && plan.cells.length}<Button size="sm" variant="outlined" severity="secondary" icon={faDownload} class="ms-auto" onClick={() => plan && onExport?.($state.snapshot(plan), seatNames)}>{$t("participation.export.open")}</Button>{/if}
          </div>
          {#if !plan.cells.length}
            <Alert severity="info">
              <p class="m-0">{$t("participation.editor.noTables")}</p>
              <Button size="sm" variant="outlined" icon={faTableCells} class="mt-2" onClick={() => showTab("room")}>{$t("participation.editor.setUpTables")}</Button>
            </Alert>
          {:else}
            <p class="m-0 text-sm text-muted" aria-live="polite">
              {#if picked}{$t("participation.editor.placeHint", { name: names.get(picked.id) ?? "" })}
              {:else}{$t("participation.editor.pickHint")}{/if}
            </p>
          {/if}
          {#if dayOnly}<Alert severity="info">{$t("participation.editor.dayOnlyNote")}</Alert>{/if}
          {#if twice.length}<Alert severity="warning">{$t("participation.editor.twice", { names: twice.join(", ") })}</Alert>{/if}

          <div class="grid grid-cols-1 gap-3 @md:min-h-0 @md:flex-1 @md:grid-cols-[minmax(0,1fr)_16rem]">
            <SeatGrid grid={plan} mode="seats" label={plan.name} {seats} {names} {seatNames} pickedCell={picked?.from} class="@md:min-h-0 @md:overflow-y-auto" onTap={tapCell} />
            <ul class="order-first m-0 flex list-none flex-wrap gap-1 p-0 @md:order-none @md:min-h-0 @md:flex-col @md:flex-nowrap @md:overflow-y-auto" aria-label={$t("participation.editor.students")}>
              {#each pickList as m (m.student.id)}
                {@const id = m.student.id}
                {@const nickname = seatNames?.[id]}
                <li class="flex max-w-full items-center gap-0.5 @md:w-full">
                  <Button size="sm" variant="outlined" class="min-w-0 max-w-full @md:flex-1" severity="secondary" pressed={picked?.id === id && picked.from === null} onClick={() => (picked = picked?.id === id && picked.from === null ? null : { id, from: null })}>
                    <span class="min-w-0 flex-1 truncate text-start">{nickname ? `${nickname} (${m.student.studentName})` : m.student.studentName}</span>
                    {#if seated.has(id)}<span class="text-xs text-muted">{$t("participation.editor.seated")}</span>{/if}
                  </Button>
                  <Button
                    size="sm"
                    variant="text"
                    severity="secondary"
                    icon={actionIcons.edit}
                    iconOnly
                    ariaLabel={$t("participation.editor.seatNameTitle", { name: m.student.studentName ?? "" })}
                    title={$t("participation.editor.seatName")}
                    onClick={() => {
                      naming = id;
                      seatNamer?.open(nickname ?? "");
                    }}
                  />
                </li>
              {/each}
            </ul>
          </div>
        {:else}
          <p class="m-0 text-muted">{$t("participation.editor.noPlan")}</p>
          <div><Button size="sm" icon={faTableCells} onClick={() => showTab("room")}>{$t("participation.editor.setUpTables")}</Button></div>
        {/if}
      {:else}
        {#if plan}
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm text-muted">{$t("participation.editor.roomOfPlan")}:</span>
            <strong class="min-w-0 truncate">{room?.name ?? $t("participation.editor.noRoom")}</strong>
            <Button size="sm" variant="outlined" severity="secondary" disabled={!otherRooms.length} onClick={() => (moveTo = otherRooms[0]?.id ?? null)}>{$t("participation.editor.changeRoom")}</Button>
            <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.add} disabled={!!creating} onClick={draftRoom}>{$t("participation.editor.newRoom")}</Button>
          </div>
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
            plans={draftPlans}
            class="@md:min-h-0 @md:flex-1"
            onSaved={roomSaved}
            onDeleted={roomDeleted}
            onCancel={creating ? () => (creating = null) : undefined}
            onDirty={(d) => (roomDirty = d)}
          />
        {/key}
      {/if}
    </div>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" disabled={busy} onClick={requestClose}>{$t("common.cancel")}</Button>
      <Button loading={busy} disabled={busy || !dirty} onClick={() => void save()}>{$t("participation.editor.save")}</Button>
    {/snippet}
  </Modal>
{/if}
{#if moveTo !== null}
  <Modal open size="small" title={$t("participation.editor.changeRoomTitle")} onClose={() => (moveTo = null)}>
    <div class="flex flex-col gap-3">
      <p class="m-0 text-sm text-muted">{$t("participation.editor.changeRoomHint")}</p>
      <Field compact label={$t("participation.editor.roomOfPlan")}>
        {#snippet children({ id })}
          <Select {id} size="sm" value={moveTo ?? ""} onchange={(e) => (moveTo = e.currentTarget.value)}>
            {#each otherRooms as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
          </Select>
        {/snippet}
      </Field>
      {#if moveLost.length}
        <Alert severity="warning">{$t("participation.editor.moveLoses", { names: moveLost.join(", ") })}</Alert>
      {:else}
        <p class="m-0 text-sm text-muted">{$t("participation.editor.moveKeeps")}</p>
      {/if}
    </div>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" onClick={() => (moveTo = null)}>{$t("common.cancel")}</Button>
      <Button severity={moveLost.length ? "danger" : "primary"} disabled={!moveRoom} onClick={moveToRoom}>{$t("participation.editor.movePlan")}</Button>
    {/snippet}
  </Modal>
{/if}
<NameDialog bind:this={planNamer} title={$t("participation.editor.renameTitle")} label={$t("participation.editor.planNameLabel")} required onSave={(name) => plan && replace({ ...plan, name })} />
<NameDialog
  bind:this={seatNamer}
  title={$t("participation.editor.seatNameTitle", { name: names.get(naming) ?? "" })}
  label={$t("participation.editor.seatName")}
  hint={$t("participation.editor.seatNameHint")}
  maxlength={30}
  onSave={setSeatName}
/>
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
  message={pending?.message ?? ""}
  confirmText={$t("participation.editor.discard")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={discardAndGo}
  onCancel={() => (pending = null)}
/>
