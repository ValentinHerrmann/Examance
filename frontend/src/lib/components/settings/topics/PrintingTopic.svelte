<script lang="ts">
  import AccountPackagesCard from "#lib/components/latex-packages/AccountPackagesCard.svelte";
  import AccountLogoCard from "#lib/components/logo/AccountLogoCard.svelte";
  import type { Notice } from "#lib/components/settings/CardNotice.svelte";
  import ExamTimerSettingCard from "#lib/components/settings/ExamTimerSettingCard.svelte";
  import SettingsForm from "#lib/components/settings/SettingsForm.svelte";
  import { t, translate } from "#lib/i18n";
  import type { SettingsCardId } from "#lib/settings/sections";
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { allowedStorageModes, effectiveLatexStore, featuresStore } from "#lib/stores/capabilities";
  import { storagePolicyStore } from "#lib/stores/storagePolicy";

  let { cards }: { cards: readonly SettingsCardId[] } = $props();

  let notice = $state.raw<Notice | null>(null);
  useTopicPanel({ onLeave: () => (notice = null) });

  function chooseEngine(engine: "server" | "local") {
    // The option is disabled when the account may not compile on the server; this guards the handler too.
    if (engine === "server" && !$featuresStore.server_latex) return;
    storagePolicyStore.updateSetting("latexCompilation", engine);
    notice = { severity: "success", text: translate("settings.status.latexSet", { mode: engine }) };
  }
</script>

<SettingsForm
  part="latex"
  bind:notice
  storageMode={$storagePolicyStore.storageMode}
  latexCompilation={$effectiveLatexStore}
  onLatexChange={chooseEngine}
  allowedModes={$allowedStorageModes}
  serverLatexEnabled={$featuresStore.server_latex === true}
/>
<AccountPackagesCard />
<AccountLogoCard />
{#if cards.includes("examtimer")}<ExamTimerSettingCard />{/if}
<p class="m-0 px-1 text-sm text-muted">{$t("settings.layoutTemplatesHint")}</p>
