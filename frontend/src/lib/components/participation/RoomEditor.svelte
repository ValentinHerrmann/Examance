<script lang="ts">
  /** Edits one room's tables (docs/dev/participation.md "Rooms"): warns first when other plans use the room, and again on Save when students would lose their table; also deletes the room. Opened through `open`, saved explicitly. */
  import { t } from "#lib/i18n";
  import { Button, ConfirmDialog, Field, Modal, Select, TextInput, actionIcons, controlCompactClass } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { deleteRoom, lostSeats, roomUsage, saveRoom, type Room, type RoomUse } from "#lib/participation/rooms";
  import { MAX_GRID, cellKey, resize, toggleCell } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import SeatGrid from "./SeatGrid.svelte";

  interface Props {
    key: CryptoKey | null;
    /** The course being edited and its students' names, so the lost-table warning can name them. */
    courseId?: string;
    names?: ReadonlyMap<string, string>;
    onSaved: (room: Room) => void;
    onDeleted?: (roomId: string) => void;
  }

  let { key, courseId, names = new Map(), onSaved, onDeleted }: Props = $props();

  let isOpen = $state(false);
  let isNew = $state(false);
  let draft = $state<Room>({ id: "", name: "", cols: 6, rows: 5, front: "top", cells: [] });
  /** Courses whose plans use the room (archived ones keep their copy and are left out). */
  let courses = $state.raw<CourseRecord[]>([]);
  /** Other plans that use the room, shown before editing. */
  let usage = $state.raw<RoomUse[]>([]);
  let asking = $state<"" | "used" | "lost" | "delete">("");
  let lostText = $state("");
  let busy = $state(false);
  let error = $state("");

  let nameMissing = $derived(!draft.name.trim());
  let allUsage = $derived(roomUsage(courses, draft.id));

  const usageText = (uses: readonly RoomUse[]) => uses.map((u) => `${u.course.title} (${u.plans.map((p) => p.name).join(", ")})`).join("; ");

  /** Opens on *room*; an existing room used by plans other than *planId* asks first. */
  export async function open(room: Room, options: { isNew?: boolean; planId?: string } = {}): Promise<void> {
    draft = structuredClone(room);
    isNew = !!options.isNew;
    error = "";
    asking = "";
    try {
      courses = isNew ? [] : (await courseRepository.getAll(key)).filter((c) => !c.archivedAt);
    } catch (err) {
      courses = [];
      error = err instanceof Error ? err.message : String(err);
    }
    usage = roomUsage(courses, room.id)
      .map((u) => ({ ...u, plans: u.plans.filter((p) => p.id !== options.planId) }))
      .filter((u) => u.plans.length);
    if (usage.length) asking = "used";
    else isOpen = true;
  }

  function close() {
    isOpen = false;
    asking = "";
  }

  function setSize(cols: string, rows: string) {
    draft = resize(draft, Number.parseInt(cols, 10), Number.parseInt(rows, 10));
  }

  /** Students losing their table: named for this course, counted for others. */
  function describeLost(): string {
    return lostSeats(courses, draft.id, draft.cells)
      .map(({ course, studentIds }) => course.id === courseId
        ? $t("participation.rooms.lostThis", { course: course.title, names: studentIds.map((id) => names.get(id) ?? "?").join(", ") })
        : $t("participation.rooms.lostOther", { course: course.title, count: studentIds.length }))
      .join("\n");
  }

  async function save(confirmed = false) {
    if (nameMissing) return;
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
      isOpen = false;
      onSaved(saved);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  async function remove() {
    busy = true;
    error = "";
    try {
      await deleteRoom(draft.id);
      close();
      onDeleted?.(draft.id);
    } catch (err) {
      asking = "";
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

{#if isOpen}
  <Modal open size="large" tall title={isNew ? $t("participation.rooms.newTitle") : $t("participation.rooms.title")} {error} onClose={close}>
    <div class="flex flex-col gap-3 @md:h-full @md:min-h-0">
      <div class="flex flex-wrap items-end gap-2">
        <Field compact label={$t("participation.rooms.name")} class="min-w-40 flex-1">
          {#snippet children({ id })}<TextInput {id} bind:value={draft.name} maxlength={60} invalid={nameMissing} class={controlCompactClass} />{/snippet}
        </Field>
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
      <SeatGrid grid={draft} mode="tables" label={draft.name} class="@md:min-h-0 @md:flex-1 @md:overflow-y-auto" onTap={(c, r) => (draft = toggleCell(draft, cellKey(c, r)))} />
    </div>
    {#snippet footer()}
      {#if !isNew}<Button variant="text" severity="danger" icon={actionIcons.delete} class="me-auto" disabled={busy} onClick={() => (asking = "delete")}>{$t("participation.rooms.delete")}</Button>{/if}
      <Button variant="outlined" severity="secondary" onClick={close}>{$t("common.cancel")}</Button>
      <Button loading={busy} disabled={busy || nameMissing} onClick={() => void save()}>{$t("common.save")}</Button>
    {/snippet}
  </Modal>
{/if}
<ConfirmDialog
  open={asking === "used"}
  title={$t("participation.rooms.usedTitle")}
  message={$t("participation.rooms.usedMessage", { courses: usageText(usage) })}
  confirmText={$t("participation.rooms.editAnyway")}
  cancelText={$t("common.cancel")}
  onConfirm={() => ((asking = ""), (isOpen = true))}
  onCancel={close}
/>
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
