<script lang="ts">
  /** The student's side of a team sign-up link (issue #434): search classmates (from 3 letters, never the whole list), pick the team, optional topic and answer, then a loud confirmation. */
  import { faPaperPlane, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, ConfirmDialog, Field, Icon, TextInput } from "#lib/components/ui";
  import { SIGNUP_TEXT_MAX, type SignupHeader, type SignupStudent } from "#lib/gradebook/teamSignup";

  interface Props {
    header: SignupHeader;
    /** Handles already in a team. */
    taken: ReadonlySet<string>;
    busy: boolean;
    error: string;
    onSubmit: (team: { members: SignupStudent[]; topic: string; note: string }) => void;
  }

  let { header, taken, busy, error, onSubmit }: Props = $props();

  /** Fewer letters show nothing, so the page never lays out the class at a glance; a UX gate only: the decrypted header holds every free name. */
  const MIN_SEARCH = 3;
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

  let picked = $state.raw<string[]>([]);
  let search = $state("");
  let topic = $state("");
  let note = $state("");
  let confirming = $state(false);

  let free = $derived(header.students.filter((s) => !taken.has(s.h)));
  let query = $derived(fold(search.trim()));
  let shown = $derived(query.length >= MIN_SEARCH ? free.filter((s) => fold(s.name).includes(query)) : []);
  let members = $derived(free.filter((s) => picked.includes(s.h)));
  let ready = $derived(members.length >= header.minSize && members.length <= header.maxSize);

  function toggle(h: string, on: boolean) {
    picked = on ? [...picked.filter((x) => x !== h), h] : picked.filter((x) => x !== h);
  }

  function confirm() {
    confirming = false;
    onSubmit({ members, topic: topic.trim(), note: note.trim() });
  }
</script>

<form class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); if (ready) confirming = true; }}>
  <p class="m-0">{$t("signup.intro")}</p>
  <Alert severity="warning">{$t("signup.once")}</Alert>
  {#if error}<Alert severity="danger">{error}</Alert>{/if}

  <div class="flex flex-col gap-2">
    <p class="m-0 text-sm font-semibold">{$t("signup.members", { min: header.minSize, max: header.maxSize })} · {$t("signup.picked", { count: members.length })}</p>
    {#if members.length}
      <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {#each members as m (m.h)}
          <li class="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-line bg-surface-raised py-1 ps-3 pe-1 text-sm">
            <span class="truncate">{m.name}</span>
            <button type="button" class="inline-flex cursor-pointer items-center rounded-full border-0 bg-transparent p-1 text-muted hover:text-content pointer-coarse:p-2" aria-label={$t("signup.remove", { name: m.name })} disabled={busy} onclick={() => toggle(m.h, false)}><Icon icon={faXmark} /></button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <Field label={$t("signup.search")} hint={$t("signup.searchHint", { count: MIN_SEARCH })}>
    {#snippet children({ id })}
      <TextInput {id} type="search" bind:value={search} autocomplete="off" spellcheck={false} disabled={busy} />
    {/snippet}
  </Field>
  {#if free.length === 0}
    <p class="m-0 text-sm text-muted">{$t("signup.noneFree")}</p>
  {:else if query.length >= MIN_SEARCH}
    {#if shown.length === 0}
      <p class="m-0 text-sm text-muted">{$t("signup.noMatch")}</p>
    {:else}
      <ul class="m-0 flex max-h-72 list-none flex-col gap-1 overflow-y-auto rounded-md border border-line p-2">
        {#each shown as student (student.h)}
          <li class="min-w-0"><Checkbox checked={picked.includes(student.h)} label={student.name} disabled={busy} onChange={(on) => toggle(student.h, on)} /></li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if header.askTopic}
    <Field label={$t("signup.topic")}>{#snippet children({ id })}<TextInput {id} bind:value={topic} maxlength={SIGNUP_TEXT_MAX} disabled={busy} />{/snippet}</Field>
  {/if}
  {#if header.question}
    <Field label={header.question}>{#snippet children({ id })}<TextInput {id} bind:value={note} maxlength={SIGNUP_TEXT_MAX} disabled={busy} />{/snippet}</Field>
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
