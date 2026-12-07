<script lang="ts">
  /** The seating plans of a course (issue #389, docs/dev/participation.md): named plans (one active), a grid whose tapped cells become tables (touching cells form one), students placed by tap-to-pick then tap-to-place, a warning for a student seated twice, and seats for today only. Saves itself onto the re-read course (`courseRepository.update`); opened through `open`. */
  import { faChair, faTableCells, faUserGroup } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, ConfirmDialog, Field, Icon, Modal, SaveStatus, Select, Switch, TableScroller, TextInput, actionIcons, controlCompactClass } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { CourseRecord, SeatingPlan } from "#lib/db/schema";
  import { MAX_GRID, MAX_PLANS, cellKey, doubleSeated, dropPick, effectiveSeats, gridCells, keepStudents, mergePlans, newPlan, pruneDayChange, resize, tableIndex, toggleCell, withDayChange, type SeatPick, type Seats } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { createAutosave } from "#lib/utils/autosave";
  import { seatLabel } from "#lib/utils/studentQr";
  import FrontMarker from "./FrontMarker.svelte";
  import { edgeClass, gridStyle } from "./seatGrid";

  interface Props {
    course: CourseRecord;
    /** The course's students in class-list order. */
    members: readonly CourseMember[];
    key: CryptoKey | null;
    onSaved: (course: CourseRecord) => void;
  }

  let { course, members, key, onSaved }: Props = $props();

  /** The day the editor was opened on; the one-day change is edited for it. */
  let day = $state(today());
  let isOpen = $state(false);
  let closing = $state(false);
  let plans = $state<SeatingPlan[]>([]);
  /** The plans as last read or saved: a save only replaces the ones changed since, never plans edited elsewhere meanwhile. */
  let opened: SeatingPlan[] = [];
  let activeId = $state<string | undefined>(undefined);
  let editId = $state("");
  let mode = $state<"tables" | "seats">("tables");
  /** The picked student stays in their seat until placed, so closing with a pick loses nothing. */
  let picked = $state<SeatPick | null>(null);
  let dayOnly = $state(false);
  let deleting = $state(false);

  const autosave = createAutosave({ run: save });

  let plan = $derived(plans.find((p) => p.id === editId));
  let seats = $derived(plan ? seatsOf(plan) : {});
  let tables = $derived(tableIndex(plan?.cells ?? []));
  let cells = $derived(gridCells(plan));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let classmates = $derived([...names.values()]);
  let seated = $derived(new Set(Object.values(seats)));
  /** Unseated students first, each group in class-list order. */
  let pickList = $derived([...members.filter((m) => !seated.has(m.student.id)), ...members.filter((m) => seated.has(m.student.id))]);
  let twice = $derived([...doubleSeated(seats)].map((id) => names.get(id) ?? "").filter(Boolean));

  /** Opens the editor on the course's plans; a course without one starts with an empty plan (stored with the first change). */
  export function open(): void {
    plans = structuredClone($state.snapshot(course.seatingPlans ?? []));
    opened = structuredClone($state.snapshot(plans));
    // Students who left the course give up their seats.
    plans = keepStudents(plans, new Set(members.map((m) => m.student.id)));
    if (!plans.length) plans = [newPlan($t("participation.editor.planName", { n: 1 }), 6, 5)];
    activeId = course.activeSeatingPlanId ?? plans[0].id;
    editId = plans.some((p) => p.id === activeId) ? (activeId ?? "") : plans[0].id;
    day = today();
    mode = "tables";
    picked = null;
    dayOnly = false;
    isOpen = true;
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
    const p = newPlan($t("participation.editor.planName", { n: plans.length + 1 }), plan?.cols ?? 6, plan?.rows ?? 5);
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

  function setSize(cols: string, rows: string) {
    if (plan) replace(resize(plan, Number.parseInt(cols, 10), Number.parseInt(rows, 10)));
  }

  function clearDayChange() {
    if (!plan) return;
    const { dayChange: _today, ...usual } = plan;
    replace(usual);
  }

  /** Tables mode toggles the cell; seats mode drops the pick there (`dropPick`), or picks up whoever sits there. */
  function tapCell(c: number, r: number) {
    if (!plan) return;
    const cell = cellKey(c, r);
    if (mode === "tables") {
      replace(toggleCell(plan, cell));
      return;
    }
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

  function cellLabel(c: number, r: number): string {
    const position = $t("participation.editor.cell", { row: r + 1, col: c + 1 });
    const id = seats[cellKey(c, r)];
    return id ? `${position}, ${names.get(id) ?? ""}` : position;
  }
</script>

{#if isOpen}
  <Modal open size="full" tall title={$t("participation.editor.title")} {closing} onClose={close}>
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
          <Field compact label={$t("participation.editor.cols")} class="w-24">
            {#snippet children({ id })}<TextInput {id} type="number" min={1} max={MAX_GRID} value={String(plan.cols)} class={controlCompactClass} onchange={(e) => setSize(e.currentTarget.value, String(plan?.rows ?? 1))} />{/snippet}
          </Field>
          <Field compact label={$t("participation.editor.rows")} class="w-24">
            {#snippet children({ id })}<TextInput {id} type="number" min={1} max={MAX_GRID} value={String(plan.rows)} class={controlCompactClass} onchange={(e) => setSize(String(plan?.cols ?? 1), e.currentTarget.value)} />{/snippet}
          </Field>
          <Field compact label={$t("participation.editor.front")} class="w-36">
            {#snippet children({ id })}
              <Select {id} size="sm" value={plan.front} onchange={(e) => plan && replace({ ...plan, front: e.currentTarget.value === "bottom" ? "bottom" : "top" })}>
                <option value="top">{$t("participation.editor.frontTop")}</option>
                <option value="bottom">{$t("participation.editor.frontBottom")}</option>
              </Select>
            {/snippet}
          </Field>
          <div class="flex gap-1" role="group" aria-label={$t("participation.editor.mode")}>
            <Button size="sm" variant="outlined" severity="secondary" icon={faTableCells} pressed={mode === "tables"} onClick={() => ((mode = "tables"), (picked = null))}>{$t("participation.editor.tables")}</Button>
            <Button size="sm" variant="outlined" severity="secondary" icon={faUserGroup} pressed={mode === "seats"} onClick={() => (mode = "seats")}>{$t("participation.editor.seats")}</Button>
          </div>
          {#if mode === "seats"}
            <Switch bind:checked={dayOnly} label={$t("participation.editor.dayOnly")} onChange={() => (picked = null)} />
            {#if dayOnly && plan.dayChange?.date === day}<Button size="sm" variant="text" onClick={clearDayChange}>{$t("participation.editor.usualSeats")}</Button>{/if}
          {/if}
        </div>
        <p class="m-0 text-sm text-muted" aria-live="polite">
          {#if mode === "tables"}{$t("participation.editor.tablesHint")}
          {:else if picked}{$t("participation.editor.placeHint", { name: names.get(picked.id) ?? "" })}
          {:else}{$t("participation.editor.pickHint")}{/if}
        </p>
        {#if mode === "seats" && dayOnly}<Alert severity="info">{$t("participation.editor.dayOnlyNote")}</Alert>{/if}
        {#if twice.length}<Alert severity="warning">{$t("participation.editor.twice", { names: twice.join(", ") })}</Alert>{/if}

        <div class="grid grid-cols-1 gap-3 @md:min-h-0 @md:flex-1 @md:grid-cols-[minmax(0,1fr)_14rem]">
          <TableScroller label={plan.name} class="@md:min-h-0 @md:overflow-y-auto">
            <!-- A definite width: seated names truncate instead of widening the grid past the screen. -->
            <div class="flex flex-col gap-2 p-1" style="width: max(100%, {plan.cols * 2.75 + 0.5}rem)">
              {#if plan.front === "top"}<FrontMarker />{/if}
              <div class="grid" style={gridStyle(plan.cols, "2.75rem")}>
                {#each cells as { c, r } (cellKey(c, r))}
                  {@const cell = cellKey(c, r)}
                  {@const isTable = tables.has(cell)}
                  {@const sid = isTable ? seats[cell] : undefined}
                  <button
                    type="button"
                    class="flex min-h-12 min-w-0 cursor-pointer items-center justify-center p-1 text-xs select-none {isTable ? `border-line-strong bg-primary/15 ${edgeClass(tables, c, r)}` : 'border border-dashed border-line bg-transparent hover:bg-surface-inset'} {sid && cell === picked?.from ? 'ring-2 ring-focus' : ''}"
                    aria-label={cellLabel(c, r)}
                    aria-pressed={mode === "tables" ? isTable : undefined}
                    disabled={mode === "seats" && !isTable}
                    onclick={() => tapCell(c, r)}
                  >
                    {#if sid}<span class="max-w-full truncate font-medium">{seatLabel(names.get(sid) ?? "", classmates)}</span>
                    {:else if isTable}<Icon icon={faChair} class="text-muted" />{/if}
                  </button>
                {/each}
              </div>
              {#if plan.front === "bottom"}<FrontMarker />{/if}
            </div>
          </TableScroller>
          {#if mode === "seats"}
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
          {/if}
        </div>
      {:else}
        <p class="m-0 text-muted">{$t("participation.editor.noPlan")}</p>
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
