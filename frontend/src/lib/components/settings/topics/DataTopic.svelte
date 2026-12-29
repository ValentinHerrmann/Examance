<script lang="ts">
  import AccountDataCard from "#lib/components/settings/AccountDataCard.svelte";
  import DeleteAccountCard from "#lib/components/settings/DeleteAccountCard.svelte";
  import StudentDataCard from "#lib/components/settings/StudentDataCard.svelte";
  import { Button, Card } from "#lib/components/ui";
  import { t, translate } from "#lib/i18n";
  import type { SettingsCardId } from "#lib/settings/sections";
  import { tellUser } from "#lib/stores/appDialogs";
  import { sessionStore } from "#lib/stores/session";
  import { errorText } from "#lib/utils/errorText";

  let { cards, admin }: { cards: readonly SettingsCardId[]; admin: boolean } = $props();

  async function clearWorkspace() {
    const { clearWorkspaceAndSignOut, confirmWorkspaceClear } = await import("#lib/services/archiveService");
    try {
      if (!(await confirmWorkspaceClear(translate("settings.hygiene.confirm")))) return;
      await clearWorkspaceAndSignOut();
    } catch (err) {
      void tellUser(translate("workspace.archive.clearFailed", { message: errorText(err) }), { severity: "error" });
    }
  }
</script>

<div id="account-data" class="scroll-mt-16 lg:scroll-mt-4">
  <AccountDataCard {admin} />
</div>
{#if cards.includes("gdpr")}<StudentDataCard />{/if}
<!-- Side by side where there is room; both end something for good. -->
<div class="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-2">
  {#if cards.includes("hygiene")}
    <div id="hygiene" class="scroll-mt-16 lg:scroll-mt-4">
      <Card tone="danger" title={$t("settings.hygiene.heading")}>
        <p class="mt-0 mb-4 text-sm text-muted">{$t("settings.hygiene.description")}</p>
        <Button severity="danger" onClick={clearWorkspace}>{$t("settings.hygiene.button")}</Button>
      </Card>
    </div>
  {/if}
  <div id="delete-account" class="scroll-mt-16 lg:scroll-mt-4">
    <DeleteAccountCard email={$sessionStore.email ?? ""} />
  </div>
</div>
