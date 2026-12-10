<script lang="ts">
  // Asked once a workspace is open (issue #219): on the first sign-in after the release, and again when a later release adds a module. "Remind me" waits two days; closing the dialog counts as that.
  import { untrack } from "svelte";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { capabilitiesStore, saveModuleChoices, snoozeModuleQuestion, type ModuleName } from "#lib/stores/capabilities";
  import { applyModuleSwitch, moduleStates } from "#lib/modules/modules";
  import { Alert, Button, Modal } from "#lib/components/ui";
  import ModuleToggles from "./ModuleToggles.svelte";

  let { active = false }: { active?: boolean } = $props();

  let open = $derived(active && $capabilitiesStore?.modulesQuestion === true);
  // Only some modules were answered before: the question is about new ones.
  let onlyNew = $derived($moduleStates.some((m) => m.choice !== null));
  let values: Partial<Record<ModuleName, boolean>> = $state.raw({});
  let busy = $state(false);
  let error = $state("");

  async function run(action: () => Promise<unknown>) {
    busy = true;
    error = "";
    try {
      await action();
    } catch (err) {
      error = translate("modules.settings.saveFailed", { message: apiErrorMessage(err, "") });
    } finally {
      busy = false;
    }
  }

  const save = () => {
    const usable = $moduleStates.filter((m) => !m.blocked);
    return run(() => saveModuleChoices(Object.fromEntries(usable.map((m) => [m.name, values[m.name] !== false]))));
  };
  const snooze = () => run(snoozeModuleQuestion);

  $effect.pre(() => {
    if (!open) return;
    untrack(() => {
      values = Object.fromEntries($moduleStates.map((m) => [m.name, m.enabled])) as Partial<Record<ModuleName, boolean>>;
    });
  });
</script>

<Modal {open} size="medium" title={$t("modules.question.title")} onClose={() => !busy && void snooze()} {error}>
  <div class="flex flex-col gap-4">
    <p class="m-0 text-sm text-content">{onlyNew ? $t("modules.question.introNew") : $t("modules.question.intro")}</p>
    <ModuleToggles
      states={$moduleStates}
      {values}
      disabled={busy}
      markNew={onlyNew}
      onToggle={(name, on) => (values = applyModuleSwitch($moduleStates, values, name, on))}
    />
    <Alert severity="info">{$t("modules.question.later")}</Alert>
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={snooze}>{$t("modules.question.snooze")}</Button>
    <Button disabled={busy} onClick={save}>{$t("modules.question.save")}</Button>
  {/snippet}
</Modal>
