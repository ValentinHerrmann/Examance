<script lang="ts">
  import type { Notice } from "#lib/components/settings/CardNotice.svelte";
  import PenInputCard from "#lib/components/settings/PenInputCard.svelte";
  import SettingsForm from "#lib/components/settings/SettingsForm.svelte";
  import { LOCALE_LABELS, locale, setLocale, translate, type Locale } from "#lib/i18n";
  import type { SettingsCardId } from "#lib/settings/sections";
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { allowedStorageModes } from "#lib/stores/capabilities";
  import { storagePolicyStore } from "#lib/stores/storagePolicy";

  /** Admins find the pen detection of this device here: they have no grading topic. */
  let { cards }: { cards: readonly SettingsCardId[] } = $props();

  let notice = $state.raw<Notice | null>(null);
  useTopicPanel({ onLeave: () => (notice = null) });

  async function chooseLocale(next: Locale) {
    if (next === $locale) return;
    try {
      await setLocale(next);
      notice = { severity: "success", text: translate("settings.status.languageSet", { language: LOCALE_LABELS[next] }) };
    } catch {
      notice = { severity: "danger", text: translate("statusBar.languageFailed") };
    }
  }
</script>

<SettingsForm part="general" bind:notice storageMode={$storagePolicyStore.storageMode} uiLocale={$locale} onLocaleChange={chooseLocale} allowedModes={$allowedStorageModes} />
{#if cards.includes("pen-input")}<PenInputCard />{/if}
