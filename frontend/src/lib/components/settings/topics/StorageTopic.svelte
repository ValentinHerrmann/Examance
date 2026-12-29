<script lang="ts">
  import { apiHost } from "#lib/api/origin";
  import SettingsForm from "#lib/components/settings/SettingsForm.svelte";
  import ShareDefaultCard from "#lib/components/settings/ShareDefaultCard.svelte";
  import { currentManifest } from "#lib/db/workspace";
  import { t } from "#lib/i18n";
  import { requestedModeSwitch } from "#lib/services/storageModeSwitch";
  import { allowedStorageModes } from "#lib/stores/capabilities";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { storagePolicyStore, type StorageMode } from "#lib/stores/storagePolicy";
  import { onMount } from "svelte";

  // Who this browser's workspace is bound to (lib/db/workspace.ts).
  let owner = $state.raw<NonNullable<Awaited<ReturnType<typeof currentManifest>>>["owner"] | null>(null);

  onMount(async () => {
    await awaitSessionReady();
    owner = (await currentManifest())?.owner ?? null;
  });

  /** The root layout's move dialog carries the results over before the mode changes. */
  function changeMode(mode: StorageMode) {
    if (mode === $storagePolicyStore.storageMode || !$allowedStorageModes.includes(mode)) return;
    requestedModeSwitch.set(mode);
  }
</script>

<SettingsForm part="storage" storageMode={$storagePolicyStore.storageMode} onStorageModeChange={changeMode} allowedModes={$allowedStorageModes} />
{#if owner}
  <p class="m-0 px-1 text-xs text-muted">
    {$t("storagePolicy.workspace.ownerLabel")}: {$t("storagePolicy.workspace.ownerAccount", {
      account: $sessionStore.email ?? owner.accountEmail ?? owner.accountId ?? "?",
      server: apiHost(),
    })}
  </p>
{/if}
<ShareDefaultCard />
<ShareDefaultCard kind="exam" />
