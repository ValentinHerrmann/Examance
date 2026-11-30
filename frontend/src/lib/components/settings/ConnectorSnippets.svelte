<script lang="ts">
  /** The connector's start commands with copy buttons (issue #361): the Settings card (token placeholder) and the token dialog (the real token). */
  import { t } from "#lib/i18n";
  import { apiOrigin } from "#lib/api/origin";
  import { connectorSnippets } from "#lib/agents/connectorSnippets";
  import { createCopyState } from "#lib/utils/copyState.svelte";
  import { Button, actionIcons } from "#lib/components/ui";

  interface Props {
    token: string;
    studentData: boolean;
  }

  let { token, studentData }: Props = $props();

  const copyCli = createCopyState();
  const copyJson = createCopyState();
  let frontendUrl = $derived(typeof location === "undefined" ? "" : location.origin);
  let snippets = $derived(connectorSnippets({ frontendUrl, apiUrl: apiOrigin(), token, studentData }));
</script>

{#each [["agents.bridge.claudeCode", snippets.cli, copyCli], ["agents.bridge.json", snippets.json, copyJson]] as const as [label, snippet, state] (label)}
  <div class="flex min-w-0 flex-col gap-1">
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm font-medium text-content">{$t(label)}</span>
      <Button size="sm" variant="text" icon={actionIcons.duplicate} onClick={() => state.copy(snippet)}>{state.copied ? $t("agents.bridge.copied") : $t("agents.bridge.copy")}</Button>
    </div>
    <pre class="m-0 overflow-x-auto rounded-md bg-surface-sunken p-3 text-xs text-content">{snippet}</pre>
    {#if state.failed}<span class="text-sm text-danger-fg">{$t("agents.bridge.copyFailed")}</span>{/if}
  </div>
{/each}
