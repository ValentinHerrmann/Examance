<script lang="ts">
  /** One grade edited in place (issue #375): a popover at the tapped table cell with the picker, a note and the way to the whole class. With a mouse and keyboard a field takes "2-" + Enter and moves on to the next student; arrows move between students. */
  import { t } from "#lib/i18n";
  import { Button, LinkButton, Popover, TextInput, Textarea } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { Mark, MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";
  import { formatEntry, itemScale, parseGradeInput } from "#lib/gradebook/scales";
  import type { Suggestion } from "#lib/participation/notes";
  import { formatSuggestion } from "#lib/participation/suggestions";
  import { mediaQuery } from "#lib/stores/viewport";
  import GradeValuePicker from "./GradeValuePicker.svelte";

  interface Props {
    scheme: GradingScheme;
    item: GradeItemRecord;
    studentId: string;
    studentName: string;
    writer: MarkWriter;
    /** Bottom-left corner of the cell. */
    anchor: { x: number; y: number };
    /** A write went through: the page offers Undo. */
    onSaved: (undo: Undo, message: string) => void;
    /** Keyboard: the previous or next student in this column. */
    onMove: (step: -1 | 1) => void;
    /** The participation suggestion for this student (participation items). */
    suggestion?: Suggestion;
    /** Opens the student's participation log in place. */
    onOpenLog?: (studentId: string) => void;
    /** The whole class for this item. */
    onAll?: () => void;
    onClose: () => void;
  }

  let { scheme, item, studentId, studentName, writer, anchor, onSaved, onMove, suggestion = undefined, onOpenLog = undefined, onAll, onClose }: Props = $props();

  const finePointer = mediaQuery("(pointer: fine)");
  let open = $state(true);
  let typed = $state("");
  let invalid = $state(false);
  let noteOpen = $state(false);
  let failed = $state("");

  let scale = $derived(itemScale(item, scheme));
  let entry = $derived(writer.entryOf(item.id, studentId));
  let showNote = $derived(noteOpen || !!entry?.note);

  /** A null undo means the write failed: say so instead of closing silently. */
  function report(undo: Undo | null): boolean {
    failed = undo ? "" : writer.status.error || $t("gradebook.cell.saveFailed");
    return !!undo;
  }

  async function pick(m: Mark): Promise<boolean> {
    const undo = await writer.mark(item, studentId, m);
    if (report(undo)) onSaved(undo!, `${studentName}: ${m.value !== undefined || m.symbol ? formatEntry(m, item, scheme) : $t("gradebook.entry.removed")}`);
    return !!undo;
  }

  async function commitTyped() {
    if (!typed.trim()) {
      onMove(1);
      return;
    }
    const m = parseGradeInput(typed, scale, scheme, item.maxPoints);
    invalid = m === null;
    if (!m) return;
    if (await pick(m)) onMove(1);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitTyped();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      onMove(e.key === "ArrowDown" ? 1 : -1);
    }
  }

  async function saveNote(note: string) {
    if ((entry?.note ?? "") !== note) report(await writer.saveNote(item, studentId, note));
  }

  /** Focuses the typing field on mouse-and-keyboard devices only; a phone keeps its keyboard closed. */
  function focusOnFine(node: HTMLElement) {
    if ($finePointer) node.querySelector("input")?.focus();
  }
</script>

<Popover bind:open anchorPoint={anchor} {onClose} panelClass="w-max max-w-[min(26rem,calc(100vw-1rem))] p-3">
  <div class="flex flex-col gap-2">
    <div class="min-w-0">
      <div class="truncate font-semibold">{studentName}</div>
      <div class="truncate text-sm text-muted">{item.title}</div>
    </div>
    {#if item.participation && suggestion}
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span class={suggestion.belowMin ? "font-semibold text-warning-fg" : ""} title={suggestion.belowMin ? $t("gradebook.takeOver.tooFewTitle") : undefined}>
          {$t("gradebook.takeOver.count", { count: suggestion.count })}{suggestion.belowMin ? ` (${$t("gradebook.takeOver.tooFew")})` : ""}
        </span>
        <span>{suggestion.value === null ? $t("gradebook.takeOver.none") : $t("gradebook.takeOver.suggestion", { value: formatSuggestion(suggestion.value, scheme) })}</span>
        {#if onOpenLog}<LinkButton onClick={() => onOpenLog(studentId)}>{$t("gradebook.takeOver.openLog")}</LinkButton>{/if}
      </div>
    {/if}
    {#if $finePointer && scale !== "raw"}
      <div use:focusOnFine>
        <TextInput
          bind:value={typed}
          size="sm"
          class="w-28"
          placeholder={entry ? formatEntry(entry, item, scheme) : $t("gradebook.cell.typeHint")}
          aria-label={$t("gradebook.cell.type")}
          {invalid}
          onkeydown={onKey}
        />
      </div>
    {/if}
    <GradeValuePicker {scale} {scheme} size="sm" value={entry?.value} symbol={entry?.symbol} tendency={entry?.tendency} maxPoints={item.maxPoints} label={studentName} onPick={(m) => void pick(m)} />
    {#if failed}<p class="m-0 text-sm text-danger-fg" role="alert">{failed}</p>{/if}
    {#if showNote}
      <Textarea value={entry?.note ?? ""} rows={2} placeholder={$t("gradebook.entry.note")} aria-label={$t("gradebook.entry.note")} onchange={(e: Event) => saveNote((e.currentTarget as HTMLTextAreaElement).value.trim())} />
    {/if}
    <div class="flex flex-wrap items-center justify-between gap-2">
      {#if !showNote}<Button size="sm" variant="text" onClick={() => (noteOpen = true)}>{$t("gradebook.cell.addNote")}</Button>{:else}<span></span>{/if}
      {#if onAll}<Button size="sm" variant="text" onClick={onAll}>{$t("gradebook.cell.allStudents")}</Button>{/if}
    </div>
  </div>
</Popover>
