<script module lang="ts">
  import type { ParticipationNoteRecord } from "#lib/db/schema";

  export interface NoteTarget {
    student: { id: string; name: string };
    /** The note to change; absent for a new one. */
    note?: ParticipationNoteRecord;
    /** A new note's lesson date (ISO), the page's lesson date. */
    date: string;
  }
</script>

<script lang="ts">
  /** One participation note (issue #389), opened by a tap on a student or from the log: a new note logs at once when a symbol or grade is tapped with no comment typed (the quick path), else on Save; a change keeps the old version in the log through `NoteWriter.edit` and may move the lesson date. Opened through `open`. */
  import { onDestroy } from "svelte";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { today } from "#lib/courses/courseRoster";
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

  /** Direct grades only where the course allows them, with no symbols to tap, or to show a note that holds one. */
  let offerGrades = $derived(!!scheme.participation?.grades || !scheme.symbols.length || (target?.note?.value !== undefined && !target.note.symbol));

  let hasContent = $derived(!!mark.symbol || mark.value !== undefined || !!comment.trim());

  /** After a bare digit on a new note the sheet waits this long for + or − before it saves. */
  const TENDENCY_WAIT_MS = 1500;
  let pendingSave: ReturnType<typeof setTimeout> | undefined;
  const cancelPending = () => clearTimeout(pendingSave);
  onDestroy(cancelPending);

  function close() {
    cancelPending();
    dirty.request();
  }

  /** Opens the sheet for a new note of *student* or a change of *note*. */
  export function open(next: NoteTarget): void {
    cancelPending();
    const from: NoteMark = next.note ?? {};
    mark = { symbol: from.symbol, value: from.value, tendency: from.tendency };
    comment = next.note?.comment ?? "";
    date = next.note?.date ?? next.date;
    initial = signature();
    error = "";
    target = next;
  }

  async function save() {
    cancelPending();
    if (!target || busy || !hasContent || !date) return;
    const { student, note } = target;
    const fields = { symbol: mark.symbol, value: mark.symbol ? undefined : mark.value, tendency: mark.symbol ? undefined : mark.tendency, comment: comment.trim() || undefined };
    busy = true;
    const outcome = note ? await writer.edit(note, { ...fields, date }) : await writer.log(courseId, student.id, fields, date);
    busy = false;
    if (outcome === null) {
      error = writer.status.error || $t("participation.note.failed");
      return;
    }
    onSaved?.(outcome, `${student.name}: ${markText(fields, scheme) || $t("participation.note.commentOnly")}`);
    dirty.force();
  }

  /** A complete mark on a new note without a comment saves at once, a bare digit after a short wait for + or −; a typed comment waits for Save. */
  function pick(next: NoteMark, tendencyMayFollow?: boolean) {
    cancelPending();
    mark = next;
    if (!target || target.note || comment.trim() || (!next.symbol && next.value === undefined)) return;
    if (tendencyMayFollow) pendingSave = setTimeout(() => void save(), TENDENCY_WAIT_MS);
    else void save();
  }
</script>

{#if target}
  <Modal open size="small" title={target.note ? $t("participation.note.editTitle", { name: target.student.name }) : $t("participation.note.newTitle", { name: target.student.name })} {error} focusField={!!target.note} onClose={close}>
    <form
      id="participation-note"
      class="flex flex-col gap-4"
      onsubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {#if !target.note}
        <p class="m-0 text-sm {date === today() ? 'text-muted' : 'font-semibold text-warning-fg'}">
          {$t("participation.note.lessonOn", { date: $fmt.date(`${date}T00:00`) })} · {$t("participation.note.quickHint")}
        </p>
      {/if}
      <MarkPicker {scheme} {mark} size="lg" grades={offerGrades} onPick={pick} disabled={busy} />
      <Field label={$t("participation.note.comment")}>
        {#snippet children({ id })}<Textarea {id} rows={2} bind:value={comment} disabled={busy} oninput={cancelPending} />{/snippet}
      </Field>
      {#if target.note}
        <Field label={$t("participation.lesson.date")} class="max-w-48">
          {#snippet children({ id })}<TextInput {id} type="date" bind:value={date} required disabled={busy} />{/snippet}
        </Field>
      {/if}
    </form>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" onClick={close}>{$t("common.cancel")}</Button>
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
