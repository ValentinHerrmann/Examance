<script lang="ts">
  import { apiHost } from "#lib/api/origin";
  import GradingLayoutCard from "#lib/components/settings/GradingLayoutCard.svelte";
  import OmrDetectionSettingsCard from "#lib/components/settings/OmrDetectionSettingsCard.svelte";
  import OmrDonationCard from "#lib/components/settings/OmrDonationCard.svelte";
  import PenInputCard from "#lib/components/settings/PenInputCard.svelte";
  import ReviewMailCard from "#lib/components/settings/ReviewMailCard.svelte";
  import type { SettingsCardId } from "#lib/settings/sections";
  import { omrSettingsStore } from "#lib/stores/omrSettings";
  import { trainingDonationStore } from "#lib/stores/trainingDonation";

  interface Props {
    cards: readonly SettingsCardId[];
    /** The server accepts donations and the account may send them. */
    donationAvailable: boolean;
  }

  let { cards, donationAvailable }: Props = $props();
</script>

{#if cards.includes("omr")}
  <OmrDetectionSettingsCard profile={$omrSettingsStore} onSave={(params) => omrSettingsStore.save(params)} onReset={() => omrSettingsStore.reset()} />
{/if}
{#if cards.includes("grading-layout")}<GradingLayoutCard />{/if}
{#if cards.includes("pen-input")}<PenInputCard scratchOut />{/if}
{#if cards.includes("review-mail")}<ReviewMailCard />{/if}
{#if cards.includes("donation")}
  <OmrDonationCard
    enabled={$trainingDonationStore.enabled}
    available={donationAvailable}
    host={apiHost()}
    onChange={(enabled) => trainingDonationStore.setEnabled(enabled)}
  />
{/if}
