<script lang="ts">
  import { faPlay } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { Alert, Button } from "#lib/components/ui";

  /** Says that the account's sharing is paused, with Resume; renders nothing while it runs. */
  interface Props {
    busy?: boolean;
    onResume: () => void;
  }

  let { busy = false, onResume }: Props = $props();
</script>

{#if $capabilitiesStore?.sharingPaused === true}
  <Alert severity="warning" class="mb-3 xl:mb-6">
    {$t("forks.pause.banner")}
    {#snippet actions()}
      <Button size="sm" variant="outlined" severity="secondary" icon={faPlay} loading={busy} onClick={onResume}>{$t("forks.pause.resume")}</Button>
    {/snippet}
  </Alert>
{/if}
