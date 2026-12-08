<script lang="ts">
  /** Creates one agent token (issue #361, docs/dev/agent_bridge.md): name, lifetime, scopes, the local-AI acknowledgement for student data, the legal warning for point suggestions and a fresh factor. Opened through `open(scopes)`; the full token is shown once. */
  import { get } from "svelte/store";
  import { faKey, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { createAgentToken, type AgentLifetimeDays, type AgentScope, type AgentScopeInfo, type FactorConfirmation } from "#lib/api/agentTokens";
  import { toBase64url } from "#lib/crypto/aesGcm";
  import { buildAgentEnvelope, vaultFromSession, type AgentEnvelopePayload } from "#lib/services/keyEnvelopeService";
  import { passkeyAssertion } from "#lib/services/secondFactor";
  import { sessionStore } from "#lib/stores/session";
  import { createCopyState } from "#lib/utils/copyState.svelte";
  import { Alert, Button, Checkbox, Field, Modal, Radio, Select, TextInput, controlClass } from "#lib/components/ui";
  import AgentScopeTile from "./AgentScopeTile.svelte";
  import ConnectorSnippets from "./ConnectorSnippets.svelte";

  interface Props {
    /** After a token was created, so the list reloads. */
    onCreated?: () => void;
  }

  let { onCreated }: Props = $props();

  const LIFETIMES: AgentLifetimeDays[] = [1, 7, 30, 90];
  type Factor = FactorConfirmation["factor"];

  let isOpen = $state(false);
  let infos = $state.raw<AgentScopeInfo[]>([]);
  let name = $state("");
  let lifetime = $state<AgentLifetimeDays>(30);
  let selected = $state.raw<ReadonlySet<AgentScope>>(new Set());
  let localAck = $state(false);
  let scoresAck = $state(false);
  let factor = $state<Factor>("password");
  let password = $state("");
  let code = $state("");
  let busy = $state(false);
  let error = $state("");
  let created = $state<{ token: string; student: boolean } | null>(null);
  const copy = createCopyState();

  let contentScopes = $derived(infos.filter((i) => !i.student_data));
  let studentScopes = $derived(infos.filter((i) => i.student_data));
  let wantsStudentData = $derived(studentScopes.some((i) => selected.has(i.scope)));
  let wantsScores = $derived(selected.has("scores:write") || selected.has("grades:suggest"));
  let factorReady = $derived(factor === "passkey" || (factor === "password" ? password.length > 0 : code.trim().length >= 6));
  let ready = $derived(
    name.trim().length > 0 && selected.size > 0 && (!wantsStudentData || localAck) && (!wantsScores || scoresAck) && factorReady && !busy
  );

  export function open(scopes: AgentScopeInfo[]) {
    infos = scopes;
    name = "";
    lifetime = 30;
    selected = new Set();
    localAck = false;
    scoresAck = false;
    factor = "password";
    password = "";
    code = "";
    error = "";
    created = null;
    isOpen = true;
  }

  function close() {
    // Never keep the shown token or the typed secret around after the dialog.
    isOpen = false;
    created = null;
    password = "";
    code = "";
  }

  const requiresOf = (scope: AgentScope) => infos.find((i) => i.scope === scope)?.requires ?? [];

  /** A scope pulls in the scopes it needs; unticking a needed scope drops the scopes that need it, in both cases through every step. */
  function toggle(scope: AgentScope, on: boolean) {
    const next = new Set(selected);
    const todo = [scope];
    for (let s = todo.pop(); s; s = todo.pop()) {
      if (on) {
        next.add(s);
        todo.push(...requiresOf(s).filter((r) => !next.has(r)));
      } else {
        next.delete(s);
        todo.push(...infos.filter((i) => next.has(i.scope) && i.requires.includes(s)).map((i) => i.scope));
      }
    }
    selected = next;
    if (!next.has("scores:write") && !next.has("grades:suggest")) scoresAck = false;
  }

  /** The tile's line: why it is unavailable, else what it allows and the scope it pulls in. */
  function scopeText(info: AgentScopeInfo): string {
    if (info.unavailable_reason) return $t(`agents.reasons.${info.unavailable_reason}`);
    const text = $t(`agents.scopes.${info.scope}.text`);
    if (info.requires.length === 0) return text;
    const scopes = info.requires.map((r) => $t("agents.dialog.requiredScope", { scope: $t(`agents.scopes.${r}.title`) })).join(", ");
    return [text, $t("agents.dialog.requires", { scopes })].join(" ");
  }

  async function confirmation(): Promise<FactorConfirmation> {
    if (factor === "password") return { factor, password };
    if (factor === "totp") return { factor, code: code.trim() };
    const { options, assertion } = await passkeyAssertion();
    return { factor, handle: options.handle, challenge_b64: options.challenge_b64, credential_json: assertion.credentialJson };
  }

  async function create() {
    if (!ready) return;
    busy = true;
    error = "";
    try {
      let envelope: AgentEnvelopePayload | undefined;
      let keySecret: Uint8Array | null = null;
      if (wantsStudentData) {
        const vault = vaultFromSession();
        const teacherId = get(sessionStore).teacherId;
        if (!vault || !teacherId) throw new Error(translate("agents.dialog.locked"));
        ({ payload: envelope, keySecret } = await buildAgentEnvelope(teacherId, vault));
      }
      const scopes = infos.map((i) => i.scope).filter((s) => selected.has(s));
      const res = await createAgentToken({ name: name.trim(), lifetime_days: lifetime, scopes, envelope, confirmation: await confirmation() });
      // The key part never went to the server: only the string shown here carries it.
      created = { token: keySecret ? `${res.token}.${toBase64url(keySecret)}` : res.token, student: !!keySecret };
      password = "";
      code = "";
      onCreated?.();
    } catch (err) {
      error = apiErrorMessage(err, err instanceof Error && err.message ? err.message : translate("agents.dialog.failed"));
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={isOpen} size="medium" tall title={created ? $t("agents.dialog.createdTitle") : $t("agents.dialog.title")} onClose={close} error={error || undefined}>
  {#if created}
    <div class="flex flex-col gap-3">
      <Alert severity="warning">{$t("agents.dialog.createdHint")}</Alert>
      {#if created.student}
        <Alert severity="danger">{$t("agents.dialog.createdStudentHint")}</Alert>
      {/if}
      <textarea readonly rows="3" class={[controlClass, "w-full font-mono text-sm break-all"]} onfocus={(e) => e.currentTarget.select()}>{created.token}</textarea>
      <div class="flex flex-wrap items-center gap-2">
        <Button icon={faKey} onClick={() => created && copy.copy(created.token)}>{copy.copied ? $t("agents.bridge.copied") : $t("agents.bridge.copy")}</Button>
        {#if copy.failed}<span class="text-sm text-danger-fg">{$t("agents.bridge.copyFailed")}</span>{/if}
      </div>
      <h3 class="m-0 mt-2 text-base font-medium text-content">{$t("agents.dialog.startHeading")}</h3>
      <p class="m-0 text-sm text-muted">{$t("agents.dialog.startHint")}</p>
      <ConnectorSnippets token={created.token} studentData={created.student} />
    </div>
  {:else}
    <div class="flex flex-col gap-4">
      <div class="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Field label={$t("agents.dialog.name")}>
          {#snippet children({ id })}
            <TextInput {id} bind:value={name} maxlength={64} placeholder={$t("agents.dialog.namePlaceholder")} disabled={busy} />
          {/snippet}
        </Field>
        <Field label={$t("agents.dialog.lifetime")}>
          {#snippet children({ id })}
            <Select {id} value={String(lifetime)} disabled={busy} onchange={(e) => (lifetime = Number(e.currentTarget.value) as AgentLifetimeDays)}>
              {#each LIFETIMES as days (days)}
                <option value={String(days)}>{days === 1 ? $t("agents.dialog.day") : $t("agents.dialog.days", { n: days })}</option>
              {/each}
            </Select>
          {/snippet}
        </Field>
      </div>

      <section class="flex flex-col gap-2">
        <h3 class="m-0 text-base font-medium text-content">{$t("agents.groups.content")}</h3>
        <div class="grid gap-2 @md:grid-cols-2">
          {#each contentScopes as info (info.scope)}
            <AgentScopeTile {info} text={scopeText(info)} checked={selected.has(info.scope)} disabled={busy} onToggle={(on) => toggle(info.scope, on)} />
          {/each}
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="m-0 text-base font-medium text-content">{$t("agents.groups.students")}</h3>
        <div class="grid gap-2 @md:grid-cols-2">
          {#each studentScopes as info (info.scope)}
            <AgentScopeTile {info} text={scopeText(info)} checked={selected.has(info.scope)} disabled={busy} marked={selected.has(info.scope) && !localAck} onToggle={(on) => toggle(info.scope, on)} />
          {/each}
        </div>
        {#if wantsStudentData}
          <div class="rounded-md border-2 border-warning p-3">
            <Checkbox checked={localAck} disabled={busy} label={$t("agents.dialog.localAck")} onChange={(v) => (localAck = v)} />
            <p class="m-0 mt-1 text-xs text-muted">{$t("agents.dialog.localAckHint")}</p>
          </div>
        {/if}
        {#if wantsScores}
          <Alert severity="danger" icon={faTriangleExclamation} title={$t("agents.dialog.scoresWarningTitle")}>
            <p class="m-0 mb-2">{$t("agents.dialog.scoresWarning")}</p>
            <Checkbox checked={scoresAck} disabled={busy} label={$t("agents.dialog.scoresAck")} onChange={(v) => (scoresAck = v)} />
          </Alert>
        {/if}
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="m-0 text-base font-medium text-content">{$t("agents.dialog.confirmHeading")}</h3>
        <div class="flex flex-wrap gap-x-4 gap-y-1">
          {#each [["password", "agents.dialog.factorPassword"], ["totp", "agents.dialog.factorTotp"], ["passkey", "agents.dialog.factorPasskey"]] as const as [value, label] (value)}
            <Radio name="agent-factor" group={factor} {value} disabled={busy} label={$t(label)} onchange={() => (factor = value)} />
          {/each}
        </div>
        {#if factor === "password"}
          <Field label={$t("agents.dialog.password")}>
            {#snippet children({ id })}<TextInput {id} type="password" autocomplete="current-password" bind:value={password} disabled={busy} />{/snippet}
          </Field>
        {:else if factor === "totp"}
          <Field label={$t("agents.dialog.code")}>
            {#snippet children({ id })}<TextInput {id} inputmode="numeric" autocomplete="one-time-code" maxlength={10} bind:value={code} disabled={busy} />{/snippet}
          </Field>
        {:else}
          <p class="m-0 text-sm text-muted">{$t("agents.dialog.passkeyHint")}</p>
        {/if}
      </section>
    </div>
  {/if}

  {#snippet footer()}
    {#if created}
      <Button onClick={close}>{$t("agents.dialog.done")}</Button>
    {:else}
      <Button severity="primary" icon={faKey} loading={busy} disabled={!ready} onClick={create}>{$t("agents.dialog.create")}</Button>
    {/if}
  {/snippet}
</Modal>
