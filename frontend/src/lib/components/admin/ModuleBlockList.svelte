<script lang="ts">
  // The switches of `ModuleBlocks` (issue #219): on = visible; a module under a hidden one shows off and locked.
  import type { ModuleName } from "#lib/stores/capabilities";
  import { moduleDepth, moduleStates } from "#lib/modules/modules";
  import { t } from "#lib/i18n";
  import { Switch } from "#lib/components/ui";

  interface Props {
    blocked: readonly ModuleName[];
    disabled?: boolean;
    onChange: (blocked: ModuleName[]) => void;
  }

  let { blocked, disabled = false, onChange }: Props = $props();
  const indents = ["", "ml-6", "ml-12", "ml-18"];

  function ancestorBlocked(module: ModuleName): boolean {
    let parent = $moduleStates.find((m) => m.name === module)?.parent ?? null;
    while (parent) {
      if (blocked.includes(parent)) return true;
      const current: ModuleName = parent;
      parent = $moduleStates.find((m) => m.name === current)?.parent ?? null;
    }
    return false;
  }

  function set(module: ModuleName, allowed: boolean) {
    onChange(allowed ? blocked.filter((m) => m !== module) : [...blocked, module]);
  }
</script>

<ul class="m-0 flex list-none flex-col gap-2 p-0">
  {#each $moduleStates as state (state.name)}
    {@const inherited = ancestorBlocked(state.name)}
    <li class={indents[Math.min(moduleDepth($moduleStates, state.name), 3)]}>
      <Switch
        checked={!inherited && !blocked.includes(state.name)}
        disabled={disabled || inherited}
        label={$t(`modules.names.${state.name}`)}
        onChange={(allowed) => set(state.name, allowed)}
      />
    </li>
  {/each}
</ul>
<p class="m-0 mt-2 text-xs text-muted">{$t("modules.admin.hint")}</p>
