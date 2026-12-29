<script lang="ts">
  // Settings › Features (issue #219): every app module the account may use, saved at once on each switch.
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { saveModuleChoices, type ModuleName } from "#lib/stores/capabilities";
  import { moduleStates } from "#lib/modules/modules";
  import { Alert, Card } from "#lib/components/ui";
  import ModuleToggles from "./ModuleToggles.svelte";

  let busy = $state(false);
  let error = $state("");
  useTopicPanel({ unsaved: () => !!error, onLeave: () => (error = "") });
  let values = $derived(Object.fromEntries($moduleStates.map((m) => [m.name, m.enabled])) as Partial<Record<ModuleName, boolean>>);

  async function toggle(name: ModuleName, on: boolean) {
    busy = true;
    error = "";
    try {
      // Only the switched module: the server turns parents on and children off, and blocked or never-asked modules keep their answer.
      await saveModuleChoices({ [name]: on });
    } catch (err) {
      error = translate("modules.settings.saveFailed", { message: apiErrorMessage(err, "") });
    } finally {
      busy = false;
    }
  }
</script>

{#if $moduleStates.length > 0}
  <div id="features" class="scroll-mt-16 lg:scroll-mt-4">
    <Card>
      <h2 class="m-0 mb-2 text-lg font-semibold text-content">{$t("modules.settings.heading")}</h2>
      <p class="mt-0 mb-4 text-sm text-muted">{$t("modules.settings.description")}</p>
      <ModuleToggles states={$moduleStates} {values} disabled={busy} onToggle={toggle} />
      {#if error}
        <Alert severity="danger" class="mt-3">{error}</Alert>
      {/if}
    </Card>
  </div>
{/if}
