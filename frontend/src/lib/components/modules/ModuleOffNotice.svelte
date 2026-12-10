<script lang="ts">
  // Shown by the root layout instead of a page whose module is off (issue #219): old links and bookmarks explain themselves.
  import { t } from "#lib/i18n";
  import type { ModuleName } from "#lib/stores/capabilities";
  import { moduleStates } from "#lib/modules/modules";
  import { Button, EmptyState, PageShell } from "#lib/components/ui";

  let { name }: { name: ModuleName } = $props();
  let blocked = $derived($moduleStates.find((m) => m.name === name)?.blocked === true);
</script>

<PageShell center>
  <EmptyState
    title={$t("modules.off.title", { name: $t(`modules.names.${name}`) })}
    description={blocked ? $t("modules.off.blockedText") : $t("modules.off.text")}
  >
    {#snippet actions()}
      {#if !blocked}
        <Button href="/settings#features">{$t("modules.off.openSettings")}</Button>
      {/if}
    {/snippet}
  </EmptyState>
</PageShell>
