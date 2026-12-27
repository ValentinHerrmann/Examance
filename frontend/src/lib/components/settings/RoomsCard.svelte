<script lang="ts">
  /** The account's rooms for seating plans (docs/dev/participation.md "Rooms"): where each is used, plus new, edit and delete through `RoomEditor`. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert, Button, Card, actionIcons } from "#lib/components/ui";
  import RoomEditor from "#lib/components/participation/RoomEditor.svelte";
  import type { CourseRecord } from "#lib/db/schema";
  import { MAX_ROOMS, newRoom, roomUsage, type Room } from "#lib/participation/rooms";
  import { fetchRooms } from "#lib/participation/roomsApi";
  import { tablesOf } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";

  let rooms = $state.raw<Room[] | null>(null);
  let courses = $state.raw<CourseRecord[]>([]);
  let error = $state("");
  let editor: ReturnType<typeof RoomEditor> | undefined = $state();
  const key = () => get(sessionStore).sessionKey;

  async function load() {
    error = "";
    try {
      await awaitSessionReady();
      const [library, all] = await Promise.all([fetchRooms(), courseRepository.getAll(key())]);
      rooms = library;
      courses = all.filter((c) => !c.archivedAt);
    } catch {
      error = $t("participation.rooms.loadFailed");
    }
  }

  function usedIn(room: Room): string {
    const uses = roomUsage(courses, room.id);
    return uses.length ? $t("participation.rooms.usedIn", { courses: uses.map((u) => u.course.title).join(", ") }) : $t("participation.rooms.unused");
  }

  function saved(room: Room) {
    const list = rooms ?? [];
    rooms = list.some((r) => r.id === room.id) ? list.map((r) => (r.id === room.id ? room : r)) : [...list, room];
  }

  onMount(() => void load());
</script>

<div id="rooms" class="scroll-mt-16 lg:scroll-mt-4">
  <Card>
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h2 class="m-0 text-lg font-semibold text-content">{$t("participation.rooms.heading")}</h2>
      <Button size="sm" variant="outlined" icon={actionIcons.add} disabled={!rooms || rooms.length >= MAX_ROOMS} onClick={() => void editor?.open(newRoom($t("participation.rooms.defaultName", { n: (rooms?.length ?? 0) + 1 })), { isNew: true })}>{$t("participation.rooms.add")}</Button>
    </div>
    <p class="mt-0 mb-3 text-sm text-muted">{$t("participation.rooms.hint")}</p>
    {#if error}
      <Alert severity="danger">{error}</Alert>
    {:else if rooms && !rooms.length}
      <p class="m-0 text-sm text-muted">{$t("participation.rooms.empty")}</p>
    {:else if rooms}
      <ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
        {#each rooms as room (room.id)}
          <li class="flex items-center gap-2 py-2">
            <div class="min-w-0 flex-1">
              <p class="m-0 truncate font-medium text-content">{room.name}</p>
              <p class="m-0 truncate text-sm text-muted">{$t("participation.rooms.tableCount", { count: tablesOf(room.cells).length })} · {usedIn(room)}</p>
            </div>
            <Button size="sm" variant="text" severity="secondary" icon={actionIcons.edit} onClick={() => void editor?.open(room)}>{$t("participation.rooms.edit")}</Button>
          </li>
        {/each}
      </ul>
    {/if}
  </Card>
</div>
<RoomEditor bind:this={editor} key={$sessionStore.sessionKey} onSaved={saved} onDeleted={(id) => (rooms = (rooms ?? []).filter((r) => r.id !== id))} />
