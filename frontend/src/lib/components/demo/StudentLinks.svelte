<script lang="ts">
  /** Opens a result link the way the student would (issue #608); in the demo it works in this tab only. */
  import { Alert, Button } from "#lib/components/ui";
  import { demoResultLinks } from "#lib/demo/resultLinks";
  import { t } from "#lib/i18n";
  import { scrollToAnchor } from "#lib/utils/scrollToAnchor";
  import { get } from "svelte/store";

  const ANCHOR = "demo-student-links";
  let shown = get(demoResultLinks);

  // New links appear below the form that made them, often out of sight.
  $effect(() => {
    if ($demoResultLinks === shown) return;
    shown = $demoResultLinks;
    scrollToAnchor(ANCHOR);
  });
</script>

{#if $demoResultLinks.length > 0}
  <div id={ANCHOR} class="scroll-mt-20">
    <Alert severity="info" title={$t("demo.result.title")}>
      {$t("demo.result.body")}
      {#snippet actions()}
        {#each $demoResultLinks as { name, url, code } (url)}
          <Button variant="outlined" severity="secondary" size="sm" href={url}>
            {code ? $t("demo.result.openWithCode", { name, code }) : name}
          </Button>
        {/each}
      {/snippet}
    </Alert>
  </div>
{/if}
