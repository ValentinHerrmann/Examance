<script lang="ts">
  /** A room in a dialog (Settings "Rooms", docs/dev/participation.md "Rooms"): `RoomForm` with its warnings, opened through `open`. The seating editor shows the same form in its Room tab. */
  import { t } from "#lib/i18n";
  import { Modal } from "#lib/components/ui";
  import type { Room } from "#lib/participation/rooms";
  import RoomForm from "./RoomForm.svelte";

  interface Props {
    key: CryptoKey | null;
    onSaved: (room: Room) => void;
    onDeleted?: (roomId: string) => void;
  }

  let { key, onSaved, onDeleted }: Props = $props();

  let room = $state.raw<Room | null>(null);
  let isNew = $state(false);

  export function open(next: Room, options: { isNew?: boolean } = {}): void {
    room = next;
    isNew = !!options.isNew;
  }

  const close = () => (room = null);
</script>

{#if room}
  <Modal open size="large" tall title={isNew ? $t("participation.rooms.newTitle") : $t("participation.rooms.title")} onClose={close}>
    <RoomForm
      {key}
      {room}
      {isNew}
      class="@md:h-full @md:min-h-0"
      onSaved={(saved) => {
        close();
        onSaved(saved);
      }}
      onDeleted={(id) => {
        close();
        onDeleted?.(id);
      }}
      onCancel={close}
    />
  </Modal>
{/if}
