<script lang="ts">
  /** Settings "AI agents (MCP)" (issue #361, docs/dev/agent_bridge.md): the connector download, client snippets and the account's agent tokens with revoke (no confirmation, effective at once). */
  import { onMount } from "svelte";
  import { faDownload, faPlus, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { apiErrorMessage } from "#lib/api/client";
  import { apiOrigin } from "#lib/api/origin";
  import { listAgentTokens, revokeAgentToken, type AgentScope, type AgentToken, type AgentTokenList } from "#lib/api/agentTokens";
  import { featuresStore } from "#lib/stores/capabilities";
  import { createCopyState } from "#lib/utils/copyState.svelte";
  import { Alert, Badge, Button, Card, Spinner, actionIcons } from "#lib/components/ui";
  import AgentTokenDialog from "./AgentTokenDialog.svelte";
  import HelpButton from "#lib/components/help/HelpButton.svelte";

  const BRIDGE_PATH = "/agent/examance-mcp.mjs";

  let list = $state.raw<AgentTokenList | null>(null);
  let loadError = $state("");
  let actionError = $state("");
  let revoking = $state<string | null>(null);
  let bridgeAvailable = $state<boolean | null>(null);
  let dialog = $state<AgentTokenDialog>();
  const copyCli = createCopyState();
  const copyJson = createCopyState();

  let enabled = $derived($featuresStore.agent_access === true);
  let frontendUrl = $derived(typeof location === "undefined" ? "" : location.origin);
  let env = $derived({ EXAMANCE_URL: frontendUrl, EXAMANCE_API_URL: apiOrigin() || frontendUrl, EXAMANCE_TOKEN: "exa_…" });
  let cliSnippet = $derived(["claude mcp add examance", ...Object.entries(env).map(([k, v]) => "-e " + k + "=" + v), "-- node /path/to/examance-mcp.mjs"].join(" "));
  let jsonSnippet = $derived(JSON.stringify({ mcpServers: { examance: { command: "node", args: ["/path/to/examance-mcp.mjs"], env } } }, null, 2));
  let reasonOf = $derived(new Map((list?.scopes ?? []).map((s) => [s.scope, s.unavailable_reason])));

  async function load() {
    loadError = "";
    try {
      list = await listAgentTokens();
    } catch (err) {
      loadError = apiErrorMessage(err, translate("agents.loadFailed"));
    }
  }

  async function revoke(token: AgentToken) {
    revoking = token.id;
    actionError = "";
    try {
      await revokeAgentToken(token.id);
      await load();
    } catch (err) {
      actionError = apiErrorMessage(err, translate("agents.list.revokeFailed"));
    } finally {
      revoking = null;
    }
  }

  const expired = (token: AgentToken) => new Date(token.expires_at).getTime() <= Date.now();
  const inactive = (token: AgentToken, scope: AgentScope) => !token.effective_scopes.includes(scope);

  onMount(() => {
    void load();
    // Until the connector is built into this frontend (the bridge step of issue #361), the download is shown as unavailable.
    fetch(BRIDGE_PATH, { method: "HEAD" })
      .then((res) => (bridgeAvailable = res.ok && !(res.headers.get("content-type") ?? "").includes("text/html")))
      .catch(() => (bridgeAvailable = false));
  });
</script>

<div id="agents" class="scroll-mt-16 lg:scroll-mt-4">
  <Card>
    <div class="mb-2 flex items-center gap-2">
      <h2 class="m-0 text-xl font-medium text-content">{$t("agents.heading")}</h2>
      <HelpButton topic="agents" size="sm" />
    </div>
    <p class="mt-0 mb-4 text-sm text-muted">{$t("agents.intro")}</p>
    {#if !enabled}
      <Alert severity="info" class="mb-4">{$t("agents.disabled")}</Alert>
    {/if}

    {#if enabled}
      <section class="mb-6 flex flex-col gap-3">
        <h3 class="m-0 text-base font-medium text-content">{$t("agents.bridge.heading")}</h3>
        <div class="flex flex-wrap items-center gap-2">
          <Button icon={faDownload} href={bridgeAvailable ? BRIDGE_PATH : undefined} disabled={!bridgeAvailable} download="examance-mcp.mjs">{$t("agents.bridge.download")}</Button>
          {#if bridgeAvailable === false}<span class="text-sm text-muted">{$t("agents.bridge.unavailable")}</span>{/if}
        </div>
        <p class="m-0 text-sm text-muted">{$t("agents.bridge.hint")}</p>
        {#each [["agents.bridge.claudeCode", cliSnippet, copyCli], ["agents.bridge.json", jsonSnippet, copyJson]] as const as [label, snippet, state] (label)}
          <div class="flex min-w-0 flex-col gap-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium text-content">{$t(label)}</span>
              <Button size="sm" variant="text" icon={actionIcons.duplicate} onClick={() => state.copy(snippet)}>{state.copied ? $t("agents.bridge.copied") : $t("agents.bridge.copy")}</Button>
            </div>
            <pre class="m-0 overflow-x-auto rounded-md bg-surface-sunken p-3 text-xs text-content">{snippet}</pre>
            {#if state.failed}<span class="text-sm text-danger-fg">{$t("agents.bridge.copyFailed")}</span>{/if}
          </div>
        {/each}
        <p class="m-0 text-sm text-muted">{$t("agents.bridge.speedHint")}</p>
        <Alert severity="warning">{$t("agents.bridge.localNote")}</Alert>
      </section>
    {/if}

    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-base font-medium text-content">{$t("agents.list.heading")}</h3>
        <Button icon={faPlus} disabled={!enabled || !list} onClick={() => list && dialog?.open(list.scopes)}>{$t("agents.list.create")}</Button>
      </div>
      {#if loadError}
        <Alert severity="danger">{loadError}</Alert>
      {:else if !list}
        <Spinner />
      {:else if list.tokens.length === 0}
        <p class="m-0 text-sm text-muted">{$t("agents.list.empty")}</p>
      {:else}
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each list.tokens as token (token.id)}
            <li class="flex min-w-0 flex-col gap-2 rounded-md border border-line p-3 sm:flex-row sm:items-start sm:justify-between">
              <div class="flex min-w-0 flex-col gap-1">
                <span class="flex items-center gap-2 font-medium text-content"><Badge size="xs" icon={faRobot} severity="info" />{token.name}</span>
                <span class="text-xs text-muted">
                  {expired(token) ? $t("agents.list.expired") : $t("agents.list.expires", { date: $fmt.date(token.expires_at) })} ·
                  {token.last_used_at ? $t("agents.list.lastUsed", { date: $fmt.date(token.last_used_at) }) : $t("agents.list.neverUsed")}
                  {#if token.last_bridge_version} · {$t("agents.list.bridgeVersion", { version: token.last_bridge_version })}{/if}
                </span>
                <div class="flex flex-wrap gap-1">
                  {#if token.bridge_outdated}<Badge size="xs" severity="warning" title={$t("agents.list.outdatedHint")}>{$t("agents.list.outdated")}</Badge>{/if}
                  {#each token.scopes as scope (scope)}
                    {@const reason = reasonOf.get(scope)}
                    <Badge size="xs" severity={inactive(token, scope) ? "secondary" : "primary"} class={inactive(token, scope) ? "line-through" : ""} title={inactive(token, scope) ? $t("agents.list.inactiveHint", { reason: reason ? $t(`agents.reasons.${reason}`) : "" }) : undefined}>{$t(`agents.scopes.${scope}.title`)}</Badge>
                  {/each}
                </div>
              </div>
              <Button size="sm" severity="danger" variant="outlined" icon={actionIcons.delete} loading={revoking === token.id} onClick={() => revoke(token)}>{$t("agents.list.revoke")}</Button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if actionError}<Alert severity="danger">{actionError}</Alert>{/if}
    </section>
  </Card>
</div>

<AgentTokenDialog bind:this={dialog} onCreated={load} />
