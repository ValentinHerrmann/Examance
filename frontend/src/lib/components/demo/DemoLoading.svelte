<script lang="ts">
  /** Covers the few moments in which the demo's example data is sealed and stored (issue #608). */
  import { PageShell, ProgressBar } from "#lib/components/ui";
  import { t } from "#lib/i18n";
</script>

<PageShell width="narrow" center>
  <div class="flex flex-col gap-3 text-center" role="status">
    <p class="m-0 text-base font-medium text-content">{$t("demo.loading")}</p>
    <ProgressBar label={$t("demo.loading")} thin />
  </div>
</PageShell>
