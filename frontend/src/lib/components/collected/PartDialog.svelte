<script lang="ts">
  /** Creates, edits or deletes one part of a collected grade (issue #443); every change goes through the page's `onConfig`, which offers Undo. */
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, TextInput, actionIcons } from "#lib/components/ui";
  import type { CollectedConfig, CollectedPart } from "#lib/db/schema";
  import { today } from "#lib/courses/enrolment";
  import { defaultPreviousLesson } from "#lib/gradebook/collected";
  import { formatDate } from "#lib/utils/format";
  import { parseDecimal } from "#lib/utils/parseDecimal";

  interface Props {
    config: CollectedConfig;
    onConfig: (config: CollectedConfig, message: string) => Promise<boolean>;
  }

  let { config, onConfig }: Props = $props();

  let shown = $state(false);
  let editing = $state<CollectedPart | null>(null);
  let title = $state("");
  let date = $state("");
  let max = $state("");
  let previousLesson = $state("");
  let busy = $state(false);

  let maxPoints = $derived(parseDecimal(max));
  let valid = $derived(!!title.trim() && !!date && maxPoints !== null && maxPoints > 0);
  let fallback = $derived(defaultPreviousLesson(date, config.lessons));

  /** Opens the form for *part*, or for a new part dated today. */
  export function open(part?: CollectedPart) {
    editing = part ?? null;
    title = part?.title ?? "";
    date = part?.date ?? today();
    max = part ? String(part.maxPoints) : "";
    previousLesson = part?.previousLesson ?? "";
    shown = true;
  }

  async function commit(parts: CollectedPart[], message: string) {
    busy = true;
    const ok = await onConfig({ ...config, parts }, message);
    busy = false;
    if (ok) shown = false;
  }

  function save() {
    if (!valid || maxPoints === null) return;
    const part: CollectedPart = { ...editing, id: editing?.id ?? crypto.randomUUID(), title: title.trim(), date, maxPoints, previousLesson: previousLesson || undefined };
    const parts = editing ? config.parts.map((p) => (p.id === part.id ? part : p)) : [...config.parts, part];
    void commit(parts, editing ? $t("collected.part.editTitle") : $t("collected.part.newTitle"));
  }

  function remove() {
    if (editing) void commit(config.parts.filter((p) => p.id !== editing?.id), $t("collected.part.delete"));
  }
</script>

{#if shown}
  <Modal open size="small" title={editing ? $t("collected.part.editTitle") : $t("collected.part.newTitle")} onClose={() => (shown = false)}>
    <form
      class="flex flex-col gap-3"
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label={$t("collected.part.title")} required>
        {#snippet children({ id })}<TextInput {id} bind:value={title} placeholder={$t("collected.part.titlePlaceholder")} />{/snippet}
      </Field>
      <div class="grid grid-cols-1 gap-3 @md:grid-cols-2">
        <Field label={$t("collected.part.date")} required>
          {#snippet children({ id })}<TextInput {id} type="date" bind:value={date} />{/snippet}
        </Field>
        <Field label={$t("collected.part.maxPoints")} required>
          {#snippet children({ id })}<TextInput {id} inputmode="decimal" bind:value={max} />{/snippet}
        </Field>
      </div>
      <Field
        label={$t("collected.part.previousLesson")}
        hint={fallback ? $t("collected.part.previousLessonHint", { date: formatDate(fallback) }) : $t("collected.part.previousLessonNone")}
      >
        {#snippet children({ id })}<TextInput {id} type="date" bind:value={previousLesson} max={date || undefined} />{/snippet}
      </Field>
      <button type="submit" hidden aria-hidden="true" tabindex="-1"></button>
    </form>
    {#snippet footer()}
      {#if editing}<Button variant="text" severity="danger" icon={actionIcons.delete} disabled={busy} onClick={remove}>{$t("collected.part.delete")}</Button>{/if}
      <span class="flex-1"></span>
      <Button variant="outlined" disabled={busy} onClick={() => (shown = false)}>{$t("common.cancel")}</Button>
      <Button disabled={!valid || busy} onClick={save}>{editing ? $t("common.save") : $t("collected.part.create")}</Button>
    {/snippet}
  </Modal>
{/if}
