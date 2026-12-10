<script lang="ts">
  /** The student's side of a team sign-up link (issue #434): pick the team from the free classmates, optional topic and answer, optional code, then a loud confirmation. */
  import { faPaperPlane } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, ConfirmDialog, Field, TextInput } from "#lib/components/ui";
  import { SIGNUP_TEXT_MAX, type SignupHeader, type SignupStudent } from "#lib/gradebook/teamSignup";

  interface Props {
    header: SignupHeader;
    /** Handles already in a team. */
    taken: ReadonlySet<string>;
    codesRequired: boolean;
    busy: boolean;
    error: string;
    codeError: string;
    onSubmit: (team: { members: SignupStudent[]; topic: string; note: string; code: string }) => void;
  }

  let { header, taken, codesRequired, busy, error, codeError, onSubmit }: Props = $props();

  let picked = $state.raw<string[]>([]);
  let search = $state("");
  let topic = $state("");
  let note = $state("");
  let code = $state("");
  let confirming = $state(false);

  let free = $derived(header.students.filter((s) => !taken.has(s.h)));
  let shown = $derived(free.filter((s) => s.name.toLowerCase().includes(search.trim().toLowerCase())));
  let members = $derived(free.filter((s) => picked.includes(s.h)));
  let sizeOk = $derived(members.length >= header.minSize && members.length <= header.maxSize);
  let ready = $derived(sizeOk && (!codesRequired || !!code.trim()));

  function toggle(h: string, on: boolean) {
    picked = on ? [...picked.filter((x) => x !== h), h] : picked.filter((x) => x !== h);
  }

  function confirm() {
    confirming = false;
    onSubmit({ members, topic: topic.trim(), note: note.trim(), code: code.trim() });
  }
</script>

<form class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); if (ready) confirming = true; }}>
  <p class="m-0">{$t("signup.intro")}</p>
  <Alert severity="warning">{$t("signup.once")}</Alert>
  {#if error}<Alert severity="danger">{error}</Alert>{/if}

  <Field label={$t("signup.members", { min: header.minSize, max: header.maxSize })} hint={$t("signup.picked", { count: members.length })}>
    {#snippet children({ id })}
      <TextInput {id} type="search" bind:value={search} placeholder={$t("signup.search")} autocomplete="off" />
    {/snippet}
  </Field>
  {#if free.length === 0}
    <p class="m-0 text-sm text-muted">{$t("signup.noneFree")}</p>
  {:else}
    <ul class="m-0 grid max-h-80 list-none gap-1 overflow-y-auto rounded-md border border-line p-2 sm:grid-cols-2">
      {#each shown as student (student.h)}
        <li class="min-w-0"><Checkbox checked={picked.includes(student.h)} label={student.name} disabled={busy} onChange={(on) => toggle(student.h, on)} /></li>
      {/each}
    </ul>
  {/if}

  {#if header.askTopic}
    <Field label={$t("signup.topic")}>{#snippet children({ id })}<TextInput {id} bind:value={topic} maxlength={SIGNUP_TEXT_MAX} disabled={busy} />{/snippet}</Field>
  {/if}
  {#if header.question}
    <Field label={header.question}>{#snippet children({ id })}<TextInput {id} bind:value={note} maxlength={SIGNUP_TEXT_MAX} disabled={busy} />{/snippet}</Field>
  {/if}
  {#if codesRequired}
    <Field label={$t("signup.code")} hint={$t("signup.codeHint")} error={codeError || undefined}>
      {#snippet children({ id })}
        <TextInput {id} bind:value={code} placeholder="ABCD-EFGH" autocomplete="off" autocapitalize="characters" spellcheck={false} invalid={!!codeError} disabled={busy} class="font-mono tracking-widest" />
      {/snippet}
    </Field>
  {/if}

  <Button type="submit" block icon={faPaperPlane} loading={busy} disabled={busy || !ready}>{$t("signup.submit")}</Button>
</form>

<ConfirmDialog
  open={confirming}
  title={$t("signup.confirmTitle")}
  confirmText={$t("signup.confirm")}
  cancelText={$t("signup.back")}
  severity="danger"
  role="alertdialog"
  onConfirm={confirm}
  onCancel={() => (confirming = false)}
>
  <p class="m-0 font-semibold">{$t("signup.confirmWarning")}</p>
  <ul class="my-2 flex list-none flex-col gap-1 p-0">
    {#each members as m (m.h)}<li class="flex items-center gap-2"><span class="text-muted" aria-hidden="true">•</span>{m.name}</li>{/each}
  </ul>
  {#if topic.trim()}<p class="m-0 text-sm"><span class="font-semibold">{$t("signup.topic")}:</span> {topic.trim()}</p>{/if}
  {#if note.trim() && header.question}<p class="m-0 text-sm"><span class="font-semibold">{header.question}:</span> {note.trim()}</p>{/if}
</ConfirmDialog>
