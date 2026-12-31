<script lang="ts">
  /** The demo's one line on every page (issue #608): says what this is, starts it afresh, leads to the real app. */
  import { faArrowRight, faRotateRight } from "@fortawesome/free-solid-svg-icons";
  import { Button } from "#lib/components/ui";
  import { t } from "#lib/i18n";

  // A full load is the restart: the demo lives only in this tab's memory.
  const restart = () => window.location.assign("/");
</script>

<div class="flex shrink-0 flex-wrap items-center justify-center gap-x-3 border-b border-line bg-surface-inset px-3 text-sm text-content">
  <p class="m-0 py-1">{$t("demo.strip")}</p>
  <div class="flex items-center gap-x-1">
    <Button variant="text" severity="primary" size="sm" icon={faRotateRight} onClick={restart}>{$t("demo.restart")}</Button>
    {#if __APP_URL__}
      <Button variant="text" severity="primary" size="sm" icon={faArrowRight} href={__APP_URL__}>{$t("demo.toApp")}</Button>
    {/if}
  </div>
</div>
