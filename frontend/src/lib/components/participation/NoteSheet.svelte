<script module lang="ts">
  import type { ParticipationNoteRecord } from "#lib/db/schema";
  import type { Stamp } from "#lib/participation/notes";

  export interface NoteTarget {
    student: { id: string; name: string };
    /** The note to change; absent for a new one. */
    note?: ParticipationNoteRecord;
    /** A new note's preset mark (the current stamp). */
    stamp?: Stamp;
    /** A new note's lesson date (ISO). */
    date: string;
  }
</script>

<script lang="ts">
  /** One participation note typed or changed by hand (issue #389): mark, comment and lesson date; a new note goes through `NoteWriter.log`, a change through `edit`, which keeps the old version in the log. Opened through `open`. */
  import { t } from "#lib/i18n";
  import { Button, ConfirmDialog, Field, Modal, TextInput, Textarea } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import { markText, type NoteMark } from "#lib/participation/notes";
  import type { NoteOutcome, NoteWriter } from "#lib/participation/noteWriter.svelte";
  import { createDirtyClose } from "#lib/utils/dirtyClose.svelte";
  import MarkPicker from "./MarkPicker.svelte";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    writer: NoteWriter;
    /** After a write: its outcome and a line for the Undo notice ("Anna: ++"). */
    onSaved?: (outcome: NoteOutcome, message: string) => void;
  }

  let { courseId, scheme, writer, onSaved }: Props = $props();

  let target = $state.raw<NoteTarget | null>(null);
  let mark = $state<NoteMark>({});
  let comment = $state("");
  let date = $state("");
  let initial = "";
  let busy = $state(false);
  let error = $state("");

  const signature = () => JSON.stringify([mark.symbol, mark.value, mark.tendency, comment.trim(), date]);
  const dirty = createDirtyClose({ isDirty: () => signature() !== initial, onClose: () => (target = null) });

  let hasContent = $derived(!!mark.symbol || mark.value !== undefined || !!comment.trim());

  /** Opens the sheet for a new note of *student* or a change of *note*. */
  export function open(next: NoteTarget): void {
    const from = next.note ?? (next.stamp && next.stamp !== "comment" ? next.stamp : {});
    mark = { symbol: from.symbol, value: from.value, tendency: from.tendency };
    comment = next.note?.comment ?? "";
    date = next.note?.date ?? next.date;
    initial = signature();
    error = "";
    target = next;
  }

  async function save() {
    if (!target || !hasContent || !date) return;
    const { student, note } = target;
    const fields = { symbol: mark.symbol, value: mark.symbol ? undefined : mark.value, tendency: mark.symbol ? undefined : mark.tendency, comment: comment.trim() || undefined };
    busy = true;
    const outcome = note ? await writer.edit(note, { ...fields, date }) : await writer.log(courseId, student.id, fields, date);
    busy = false;
    if (outcome === null) {
      error = writer.status.error || $t("participation.note.failed");
      return;
    }
    onSaved?.(outcome, `${student.name}: ${markText(fields, scheme) || $t("participation.stamp.comment")}`);
    dirty.force();
  }
</script>

{#if target}
  <Modal open size="small" title={target.note ? $t("participation.note.editTitle", { name: target.student.name }) : $t("participation.note.newTitle", { name: target.student.name })} {error} onClose={dirty.request}>
    <form
      id="participation-note"
      class="flex flex-col gap-4"
      onsubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div class="flex flex-col gap-1">
        <span class="text-sm font-semibold text-content">{$t("participation.note.mark")}</span>
        <MarkPicker {scheme} {mark} onPick={(m) => (mark = m)} disabled={busy} />
      </div>
      <Field label={$t("participation.note.comment")}>
        {#snippet children({ id })}<Textarea {id} rows={3} bind:value={comment} disabled={busy} />{/snippet}
      </Field>
      <Field label={$t("participation.stamp.date")} class="max-w-48">
        {#snippet children({ id })}<TextInput {id} type="date" bind:value={date} required disabled={busy} />{/snippet}
      </Field>
      {#if !hasContent}<p class="m-0 text-sm text-muted">{$t("participation.note.empty")}</p>{/if}
    </form>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" onClick={dirty.request}>{$t("common.cancel")}</Button>
      <Button type="submit" form="participation-note" loading={busy} disabled={!hasContent || !date || busy}>{$t("common.save")}</Button>
    {/snippet}
  </Modal>
{/if}
<ConfirmDialog
  open={dirty.confirming}
  title={$t("participation.note.discardTitle")}
  message={$t("participation.note.discardMessage")}
  confirmText={$t("participation.note.discard")}
  cancelText={$t("participation.note.keep")}
  severity="danger"
  onConfirm={dirty.force}
  onCancel={dirty.cancel}
/>
