<script lang="ts">
  // The per-account switches an admin sets (issue #53), rendered from ACCOUNT_FEATURES so a new switch needs no markup change here. Exams and exercises always live on the server and have no switch.
  import { ACCOUNT_FEATURES, type AccountFeatures } from "#lib/api/admin";
  import ModuleBlocks from "./ModuleBlocks.svelte";
  import { t } from "#lib/i18n";
  import { Switch } from "#lib/components/ui";
  import { serverLatexInstalled } from "#lib/stores/capabilities";

  interface Props {
    features: AccountFeatures;
    disabled?: boolean;
    /** Leave out the "exercises are always on the server" footnote (lists repeat it per row otherwise). */
    compact?: boolean;
    /** One changed part of the features (a switch, or the blocked modules). */
    onChange: (change: Partial<AccountFeatures>) => void;
  }

  let { features, disabled = false, compact = false, onChange }: Props = $props();
</script>

<div class="flex min-w-0 flex-col gap-2">
  {#each ACCOUNT_FEATURES as key (key)}
    {@const noEffect = key === "server_latex" && !$serverLatexInstalled}
    <Switch checked={features[key]} disabled={disabled || noEffect} label={noEffect ? $t("admin.features.serverLatexMissing") : $t(`admin.features.${key}`)} onChange={(value) => onChange({ [key]: value })} />
  {/each}
  <ModuleBlocks blocked={features.blocked_modules} {disabled} onChange={(list) => onChange({ blocked_modules: list })} />
  {#if !compact}
    <p class="m-0 text-xs text-muted">{$t("admin.features.exercisesAlways")}</p>
  {/if}
</div>
