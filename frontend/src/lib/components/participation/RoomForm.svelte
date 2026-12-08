<script lang="ts">
  /** One room's name and tables (docs/dev/participation.md "Rooms"), saved explicitly: a room other plans use stays locked behind a warning until "Edit anyway", Save asks again when students would lose their table, Delete confirms. Reads its room once, so the caller remounts it (`{#key}`) for another room; inline in the seating editor's Room tab and in `RoomEditor`. */
  import { onMount, untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Alert, Button, ConfirmDialog, Field, Select, TextInput, actionIcons, controlCompactClass } from "#lib/components/ui";
  import type { CourseRecord, SeatingPlan } from "#lib/db/schema";
  import { lostSeats, roomUsage, type Room, type RoomUse } from "#lib/participation/rooms";
  import { deleteRoom, saveRoom } from "#lib/participation/roomsApi";
  import { MAX_GRID, cellKey, resize, toggleCell } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import NameDialog from "./NameDialog.svelte";
  import SeatGrid from "./SeatGrid.svelte";

  interface Props {
    key: CryptoKey | null;
    room: Room;
    isNew?: boolean;
    /** The plan being edited: its own use of the room needs no warning. */
    planId?: string;
    /** The course being edited and its students' names, so the lost-table warning can name them. */
    courseId?: string;
    names?: ReadonlyMap<string, string>;
    /** The seating editor's unsaved plans of *courseId*, counted instead of its stored ones. */
    plans?: readonly SeatingPlan[];
    onSaved: (room: Room) => void;
    onDeleted?: (roomId: string) => void;
    /** Cancel also leaves (a dialog closes, a new room is dropped); without it Cancel only discards the changes. */
    onCancel?: () => void;
    onDirty?: (dirty: boolean) => void;
    class?: string;
  }

  let { key, room, isNew = false, planId, courseId, names = new Map(), plans, onSaved, onDeleted, onCancel, onDirty, class: className = "" }: Props = $props();

  let initial = $state.raw<Room>(untrack(() => structuredClone($state.snapshot(room))));
  let draft = $state<Room>(structuredClone(untrack(() => initial)));
  /** Courses whose plans use the room (archived ones keep their copy and are left out). */
  let courses = $state.raw<CourseRecord[]>([]);
  /** The usage is known: until then (or after a failed read) nothing is editable or saved, so the warnings can never be skipped. */
  let loaded = $state(untrack(() => isNew));
  let unlocked = $state(false);
  let asking = $state<"" | "lost" | "delete">("");
  let lostText = $state("");
  let busy = $state(false);
  let error = $state("");

  let nameMissing = $derived(!draft.name.trim());
  let renamer: ReturnType<typeof NameDialog> | undefined = $state();
  /** The courses with this course's unsaved plans in place of its stored ones. */
  let counted = $derived(plans && courseId ? courses.map((c) => (c.id === courseId ? { ...c, seatingPlans: [...plans] } : c)) : courses);
  let allUsage = $derived(roomUsage(counted, draft.id));
  /** Other plans that use the room; until "Edit anyway" the form stays read-only. */
  let usage = $derived(allUsage.map((u) => ({ ...u, plans: u.plans.filter((p) => p.id !== planId) })).filter((u) => u.plans.length));
  let locked = $derived(!loaded || (!isNew && usage.length > 0 && !unlocked));
  let dirty = $derived(JSON.stringify($state.snapshot(draft)) !== JSON.stringify(initial));

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const usageText = (uses: readonly RoomUse[]) => uses.map((u) => `${u.course.title} (${u.plans.map((p) => p.name).join(", ")})`).join("; ");

  onMount(() => {
    if (isNew) return;
    courseRepository.getAll(key).then(
      (all) => {
        courses = all.filter((c) => !c.archivedAt);
        loaded = true;
      },
      (err: unknown) => (error = errorText(err)),
    );
  });

  function setSize(cols: string, rows: string) {
    draft = resize(draft, Number.parseInt(cols, 10), Number.parseInt(rows, 10));
  }

  /** Students losing their table: named for this course, counted for others. */
  function describeLost(): string {
    return lostSeats(counted, draft.id, draft.cells, initial)
      .map(({ course, studentIds }) => course.id === courseId
        ? $t("participation.rooms.lostThis", { course: course.title, names: studentIds.map((id) => names.get(id) ?? "?").join(", ") })
        : $t("participation.rooms.lostOther", { course: course.title, count: studentIds.length }))
      .join("\n");
  }

  async function save(confirmed = false) {
    if (nameMissing || locked) return;
    if (!confirmed && !isNew) {
      lostText = describeLost();
      if (lostText) {
        asking = "lost";
        return;
      }
    }
    asking = "";
    busy = true;
    error = "";
    try {
      const saved = await saveRoom({ ...$state.snapshot(draft), name: draft.name.trim() });
      initial = saved;
      draft = structuredClone(saved);
      onSaved(saved);
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  function cancel() {
    draft = structuredClone(initial);
    onCancel?.();
  }

  async function remove() {
    busy = true;
    error = "";
    try {
      await deleteRoom(draft.id);
      asking = "";
      onDeleted?.(draft.id);
    } catch (err) {
      asking = "";
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  $effect.pre(() => {
    const changed = dirty;
    untrack(() => onDirty?.(changed));
  });
</script>

<div class="flex flex-col gap-3 {className}">
  {#if error}<Alert severity="danger">{error}</Alert>{/if}
  {#if loaded && locked}
    <Alert severity="warning">
      <p class="m-0">{$t("participation.rooms.usedMessage", { courses: usageText(usage) })}</p>
      <Button size="sm" variant="outlined" class="mt-2" onClick={() => (unlocked = true)}>{$t("participation.rooms.editAnyway")}</Button>
    </Alert>
  {/if}
  <fieldset class="m-0 flex min-w-0 flex-col gap-3 border-0 p-0 @md:min-h-0 @md:flex-1" disabled={locked}>
    <div class="flex min-w-0 items-center gap-2">
      <span class="text-sm text-muted">{$t("participation.rooms.name")}:</span>
      <strong class="min-w-0 truncate">{draft.name}</strong>
      <Button size="sm" variant="text" icon={actionIcons.edit} onClick={() => renamer?.open(draft.name)}>{$t("participation.editor.rename")}</Button>
    </div>
    <div class="flex flex-wrap items-end gap-2">
      <Field compact label={$t("participation.rooms.cols")} class="w-24">
        {#snippet children({ id })}<TextInput {id} type="number" min={1} max={MAX_GRID} value={String(draft.cols)} class={controlCompactClass} onchange={(e) => setSize(e.currentTarget.value, String(draft.rows))} />{/snippet}
      </Field>
      <Field compact label={$t("participation.rooms.rows")} class="w-24">
        {#snippet children({ id })}<TextInput {id} type="number" min={1} max={MAX_GRID} value={String(draft.rows)} class={controlCompactClass} onchange={(e) => setSize(String(draft.cols), e.currentTarget.value)} />{/snippet}
      </Field>
      <Field compact label={$t("participation.rooms.front")} class="w-36">
        {#snippet children({ id })}
          <Select {id} size="sm" value={draft.front} onchange={(e) => (draft.front = e.currentTarget.value === "bottom" ? "bottom" : "top")}>
            <option value="top">{$t("participation.rooms.frontTop")}</option>
            <option value="bottom">{$t("participation.rooms.frontBottom")}</option>
          </Select>
        {/snippet}
      </Field>
    </div>
    <p class="m-0 text-sm text-muted">{$t("participation.rooms.tablesHint")}</p>
    <SeatGrid grid={draft} mode="tables" label={draft.name} class="@md:min-h-0 @md:flex-1 @md:overflow-y-auto" onTap={(c, r) => { if (!locked) draft = toggleCell(draft, cellKey(c, r)); }} />
  </fieldset>
  <div class="flex flex-wrap items-center justify-end gap-2">
    {#if !isNew}<Button variant="text" severity="danger" icon={actionIcons.delete} class="me-auto" disabled={busy || !loaded} onClick={() => (asking = "delete")}>{$t("participation.rooms.delete")}</Button>{/if}
    <Button variant="outlined" severity="secondary" disabled={busy || (!dirty && !onCancel)} onClick={cancel}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={busy || nameMissing || locked || !(dirty || isNew)} onClick={() => void save()}>{$t("participation.rooms.save")}</Button>
  </div>
</div>
<NameDialog bind:this={renamer} title={$t("participation.rooms.renameTitle")} label={$t("participation.rooms.name")} required onSave={(name) => (draft.name = name)} />
<ConfirmDialog
  open={asking === "lost"}
  title={$t("participation.rooms.lostTitle")}
  confirmText={$t("participation.rooms.saveAnyway")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={() => void save(true)}
  onCancel={() => (asking = "")}
>
  <p class="m-0">{$t("participation.rooms.lostMessage")}</p>
  <p class="m-0 whitespace-pre-line">{lostText}</p>
</ConfirmDialog>
<ConfirmDialog
  open={asking === "delete"}
  title={$t("participation.rooms.deleteTitle")}
  message={allUsage.length
    ? $t("participation.rooms.deleteUsed", { name: draft.name, courses: usageText(allUsage) })
    : $t("participation.rooms.deleteMessage", { name: draft.name })}
  confirmText={$t("participation.rooms.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={() => void remove()}
  onCancel={() => (asking = "")}
/>
