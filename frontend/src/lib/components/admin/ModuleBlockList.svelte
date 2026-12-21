<script lang="ts">
  // The switches of `ModuleBlocks` (issue #219): on = visible; a module that needs a hidden one shows off and locked.
  import type { ModuleName } from "#lib/stores/capabilities";
  import { moduleNeeds, moduleStates } from "#lib/modules/modules";
  import { t } from "#lib/i18n";
  import ModuleToggles from "#lib/components/modules/ModuleToggles.svelte";

  interface Props {
    blocked: readonly ModuleName[];
    disabled?: boolean;
    onChange: (blocked: ModuleName[]) => void;
  }

  let { blocked, disabled = false, onChange }: Props = $props();

  // A module blocked through any module it needs shows off and locked.
  let states = $derived($moduleStates.map((s) => ({ ...s, blocked: moduleNeeds($moduleStates, s.name).some((need) => blocked.includes(need)) })));
  let values = $derived(Object.fromEntries($moduleStates.map((s) => [s.name, !blocked.includes(s.name)])));

  function set(module: ModuleName, allowed: boolean) {
    onChange(allowed ? blocked.filter((m) => m !== module) : [...blocked, module]);
  }
</script>

<ModuleToggles compact {states} {values} {disabled} onToggle={set} />
<p class="m-0 mt-2 text-xs text-muted">{$t("modules.admin.hint")}</p>
