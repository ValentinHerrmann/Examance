<script lang="ts">
  import RoomsCard from "#lib/components/settings/RoomsCard.svelte";
  import RosterReminderCard from "#lib/components/settings/RosterReminderCard.svelte";
  import type { SettingsCardId } from "#lib/settings/sections";

  let { cards }: { cards: readonly SettingsCardId[] } = $props();
</script>

{#if cards.includes("roster-reminder")}<RosterReminderCard />{/if}
{#if cards.includes("rooms")}<RoomsCard />{/if}
