<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** A student's participation log (issue #389, docs/dev/participation.md): every note of every period, newest first, with its lesson date, mark, comment, when it was typed, earlier versions behind a disclosure and deleted notes struck through; edit, delete (erased while fresh, else kept struck through) and the CSV of the student or the whole course. Opened through `open(studentId)`. */
  import { get } from "svelte/store";
  import { faClockRotateLeft, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, ConfirmDialog, FloatingNotice, Icon, Menu, MenuItem, Modal, SaveStatus, actionIcons } from "#lib/components/ui";
  import type { CourseRecord, GradingScheme, ParticipationNoteRecord } from "#lib/db/schema";
  import { today } from "#lib/courses/courseRoster";
  import { isFresh } from "#lib/participation/notes";
  import { exportNotesCsv } from "#lib/participation/notesExport";
  import type { NoteOutcome, NoteWriter } from "#lib/participation/noteWriter.svelte";
  import { sessionStore } from "#lib/stores/session";
  import { compareCodeUnits } from "#lib/utils/compare";
  import { fmt } from "#lib/utils/format";
  import NoteSheet from "./NoteSheet.svelte";
  import NoteVersion from "./NoteVersion.svelte";

  interface Props {
    course: CourseRecord;
    scheme: GradingScheme;
    members: { id: string; name: string }[];
    writer: NoteWriter;
    readonly: boolean;
  }

  let { course, scheme, members, writer, readonly }: Props = $props();

  let studentId = $state<string | null>(null);
  let deleting = $state.raw<ParticipationNoteRecord | null>(null);
  let exportError = $state("");
  let sheet: ReturnType<typeof NoteSheet> | undefined = $state();
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();

  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? "";
  let name = $derived(studentId ? nameOf(studentId) : "");
  /** Newest lesson first, then newest typed; unreadable notes (no date) last. */
  let notes = $derived(
    writer.notes
      .filter((n) => n.studentId === studentId)
      .sort((a, b) => compareCodeUnits(b.date ?? "", a.date ?? "") || compareCodeUnits(b.recordedAt ?? "", a.recordedAt ?? ""))
  );

  /** Opens the log of *id*. */
  export function open(id: string): void {
    exportError = "";
    studentId = id;
  }

  function done(outcome: NoteOutcome, message: string) {
    if (outcome === "gone") notice?.show({ message: $t("participation.gone"), timeoutMs: 6000 });
    else if (outcome) notice?.show({ message, action: { label: $t("participation.undo"), onClick: () => void outcome() }, timeoutMs: 6000, progress: true });
  }

  async function confirmDelete() {
    const note = deleting;
    deleting = null;
    if (note) done(await writer.remove(note), `${name}: ${$t("participation.log.deleted")}`);
  }

  async function exportCsv(all: boolean) {
    exportError = "";
    try {
      const chosen = all ? writer.notes : notes;
      await exportNotesCsv(course.id, course.title, chosen, nameOf, scheme, get(sessionStore).sessionKey, all ? undefined : name);
    } catch (err) {
      exportError = errorText(err);
    }
  }
</script>

{#if studentId}
  <Modal open size="medium" title={$t("participation.log.title", { name })} onClose={() => (studentId = null)}>
    {#snippet status()}<SaveStatus status={writer.status} />{/snippet}
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2">
        {#if !readonly}
          <Button size="sm" icon={actionIcons.add} onClick={() => studentId && sheet?.open({ student: { id: studentId, name }, date: today() })}>{$t("participation.log.add")}</Button>
        {/if}
        <Menu label={$t("participation.log.export")} icon={actionIcons.download} showLabel chevron align="start">
          <MenuItem icon={actionIcons.download} disabled={!notes.length} onSelect={() => exportCsv(false)}>{$t("participation.log.exportStudent", { name })}</MenuItem>
          <MenuItem icon={actionIcons.download} disabled={!writer.notes.length} onSelect={() => exportCsv(true)}>{$t("participation.log.exportCourse")}</MenuItem>
        </Menu>
      </div>
      {#if exportError}<Alert severity="danger" onDismiss={() => (exportError = "")}>{exportError}</Alert>{/if}
      {#if !notes.length}
        <p class="m-0 text-muted">{$t("participation.log.empty")}</p>
      {:else}
        <ol class="m-0 flex list-none flex-col divide-y divide-line p-0">
          {#each notes as note (note.id)}
            <li class="flex min-w-0 items-start gap-2 py-2">
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                {#if note.decryptFailed}
                  <span class="flex items-center gap-1 text-warning-fg"><Icon icon={faTriangleExclamation} />{$t("participation.log.unreadable")}</span>
                {:else}
                  <NoteVersion version={note} {scheme} struck={!!note.deletedAt} />
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                    {#if note.recordedAt}<span>{$t("participation.log.recordedAt", { at: $fmt.dateTime(note.recordedAt) })}</span>{/if}
                    {#if note.editedAt}<Badge size="xs" severity="info">{$t("participation.log.edited", { at: $fmt.dateTime(note.editedAt) })}</Badge>{/if}
                    {#if note.deletedAt}<Badge size="xs" severity="danger">{$t("participation.log.deletedAt", { at: $fmt.dateTime(note.deletedAt) })}</Badge>{/if}
                  </div>
                  {#if note.history?.length}
                    <details class="text-sm">
                      <summary class="cursor-pointer text-accent"><Icon icon={faClockRotateLeft} class="me-1" />{$t("participation.log.versions", { count: note.history.length })}</summary>
                      <ol class="m-0 mt-1 flex list-none flex-col gap-2 border-s-2 border-line ps-3">
                        {#each [...note.history].reverse() as v, i (i)}
                          <li class="flex flex-col gap-0.5">
                            <NoteVersion version={v} {scheme} struck={!!v.deletedAt} />
                            <span class="text-xs text-muted">{$t("participation.log.replacedAt", { at: $fmt.dateTime(v.at) })}</span>
                          </li>
                        {/each}
                      </ol>
                    </details>
                  {/if}
                {/if}
              </div>
              {#if !readonly && !note.decryptFailed && !note.deletedAt}
                <Button iconOnly size="sm" variant="text" severity="secondary" icon={actionIcons.edit} ariaLabel={$t("participation.log.edit")} title={$t("participation.log.edit")} onClick={() => studentId && sheet?.open({ student: { id: studentId, name }, note, date: note.date ?? today() })} />
                <Button iconOnly size="sm" variant="text" severity="danger" icon={actionIcons.delete} ariaLabel={$t("participation.log.delete")} title={$t("participation.log.delete")} onClick={() => (deleting = note)} />
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
    </div>
    <FloatingNotice bind:this={notice} placement="bottom" />
  </Modal>
{/if}
<NoteSheet bind:this={sheet} courseId={course.id} {scheme} {writer} onSaved={done} />
<ConfirmDialog
  open={!!deleting}
  title={$t("participation.log.deleteTitle")}
  message={deleting && isFresh(deleting, new Date().toISOString()) ? $t("participation.log.deleteFresh") : $t("participation.log.deleteKept")}
  confirmText={$t("participation.log.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={confirmDelete}
  onCancel={() => (deleting = null)}
/>
