<script lang="ts">
  import AgentAccessCard from "#lib/components/settings/AgentAccessCard.svelte";
  import SecuritySection from "#lib/components/security/SecuritySection.svelte";
  import type { SettingsCardId } from "#lib/settings/sections";

  let { cards }: { cards: readonly SettingsCardId[] } = $props();

  let agentAccess = $state<AgentAccessCard>();
</script>

<SecuritySection onAccessEnded={() => void agentAccess?.reload()} />
{#if cards.includes("agents")}<AgentAccessCard bind:this={agentAccess} />{/if}
