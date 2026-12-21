<script lang="ts">
  // The app-module switches as a tree (issue #219), shared by the settings card and the sign-in question. Rendered from the server's catalogue; switching follows `applyModuleSwitch` (on turns on what a module needs, off turns off what needs it).
  import type { ModuleName, ModuleState } from "#lib/stores/capabilities";
  import { moduleDepth } from "#lib/modules/modules";
  import { t } from "#lib/i18n";
  import { Badge, Switch } from "#lib/components/ui";

  interface Props {
    states: ModuleState[];
    /** On/off per module as shown. */
    values: Partial<Record<ModuleName, boolean>>;
    disabled?: boolean;
    /** Mark modules the teacher was never asked about. */
    markNew?: boolean;
    /** Switches only, no descriptions (the admin's block list). */
    compact?: boolean;
    onToggle: (name: ModuleName, on: boolean) => void;
  }

  let { states, values, disabled = false, markNew = false, compact = false, onToggle }: Props = $props();
  const indents = ["", "ml-6", "ml-12", "ml-18"];
</script>

<ul class="m-0 flex list-none flex-col p-0 {compact ? 'gap-2' : 'gap-3'}">
  {#each states as state (state.name)}
    <li class="flex min-w-0 flex-col gap-0.5 {indents[Math.min(moduleDepth(states, state.name), 3)]}">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <Switch
          checked={!state.blocked && values[state.name] !== false}
          disabled={disabled || state.blocked}
          label={$t(`modules.names.${state.name}`)}
          onRequest={(on) => onToggle(state.name, on)}
        />
        {#if markNew && state.choice === null && !state.blocked}
          <Badge severity="info" size="xs">{$t("modules.question.isNew")}</Badge>
        {/if}
      </div>
      {#if !compact}
        <p class="m-0 ml-12 text-xs text-muted">
          {state.blocked ? $t("modules.settings.blocked") : $t(`modules.descriptions.${state.name}`)}
        </p>
        {#if !state.blocked && state.needs.length > 1}
          <!-- The tree shows the first need; the others are named. -->
          <p class="m-0 ml-12 text-xs text-muted">
            {$t("modules.settings.alsoNeeds", { names: state.needs.slice(1).map((need) => $t(`modules.names.${need}`)).join(", ") })}
          </p>
        {/if}
      {/if}
    </li>
  {/each}
</ul>
