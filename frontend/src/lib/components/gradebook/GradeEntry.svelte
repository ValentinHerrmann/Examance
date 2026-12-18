<script lang="ts">
  /** Entering grades for one item (issue #375), made for phones in the classroom: a list of the class with a value picker per row, or one student at a time as a card that moves on after each mark. Every mark saves at once through the page's `MarkWriter` and offers Undo. Shared by every item type until a type gets its own flow. */
  import { onDestroy, untrack } from "svelte";
  import { faChevronLeft, faChevronRight, faGear, faList, faTableCellsLarge } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Button, Field, FloatingNotice, Modal, SaveStatus, Select, Switch, Textarea, actionIcons } from "#lib/components/ui";
  import { isActive, type CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { Mark, MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";
  import { formatEntry, itemScale } from "#lib/gradebook/scales";
  import type { Suggestion } from "#lib/participation/notes";
  import { takeOverMarks } from "#lib/participation/suggestions";
  import { teamOf } from "#lib/gradebook/teams";
  import { safeLocalStorage } from "#lib/utils/storage";
  import GradeValuePicker from "./GradeValuePicker.svelte";
  import ParticipationTakeOver from "./ParticipationTakeOver.svelte";

  interface Props {
    scheme: GradingScheme;
    /** Items that take typed grades (no exams). */
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    writer: MarkWriter;
    itemId?: string;
    studentId?: string;
    /** Participation suggestions per item and student (issue #389); the rows of an item with a range offer "Take over". */
    suggestions?: ReadonlyMap<string, ReadonlyMap<string, Suggestion>>;
    /** The gear: the current item's settings. */
    onSettings?: (item: GradeItemRecord) => void;
    /** Grades for the current item from a list. */
    onImport?: (item: GradeItemRecord) => void;
    onClose: () => void;
  }

  let { scheme, items, members, writer, itemId = undefined, studentId = undefined, suggestions = undefined, onSettings, onImport, onClose }: Props = $props();

  const MODE_KEY = "gradebook_entry_mode";
  const init = untrack(() => ({ itemId: itemId ?? items[0]?.id ?? "", index: Math.max(0, members.findIndex((m) => m.student.id === studentId)), cards: !!studentId }));
  const savedMode = safeLocalStorage.getItem(MODE_KEY) === "cards" ? "cards" : "list";
  let mode = $state<"list" | "cards">(init.cards ? "cards" : savedMode);
  let autoNext = $state(true);
  let currentId = $state(init.itemId);
  let index = $state(init.index);
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();

  let item = $derived(items.find((i) => i.id === currentId));
  let scale = $derived(item ? itemScale(item, scheme) : scheme.scale);
  let member = $derived(members[index]);
  let itemSuggestions = $derived(item?.participation ? suggestions?.get(item.id) : undefined);
  let memberSuggestion = $derived(member ? itemSuggestions?.get(member.student.id) : undefined);
  const entryOf = (sid: string) => writer.entryOf(currentId, sid);
  const nameOf = (sid: string) => members.find((m) => m.student.id === sid)?.student.studentName ?? "";

  function setMode(next: "list" | "cards") {
    mode = next;
    safeLocalStorage.setItem(MODE_KEY, next);
  }

  /** Offers Undo for a write that went through: "Anna: 2-". */
  function offerUndo(undo: Undo | null, who: string, m: Mark) {
    if (!undo || !item) return;
    const text = m.value !== undefined || m.symbol ? formatEntry(m, item, scheme) : $t("gradebook.entry.removed");
    notice?.show({ message: `${who}: ${text}`, action: { label: $t("gradebook.entry.undo"), onClick: () => void undo() }, timeoutMs: 6000, progress: true });
  }

  /** After a bare digit the card waits this long for + or − before moving on. */
  const TENDENCY_WAIT_MS = 1500;
  let pendingNext: ReturnType<typeof setTimeout> | undefined;
  /** The card that waits for + or −; the hint shows only there. */
  let waitingAt = $state<number | null>(null);

  /** Moves to the next student, now or after the tendency wait; a manual move in between wins. */
  function moveOn(waitMs: number) {
    clearTimeout(pendingNext);
    const from = index;
    waitingAt = waitMs > 0 ? from : null;
    const go = () => {
      waitingAt = null;
      if (index === from) index = Math.min(members.length - 1, index + 1);
    };
    if (waitMs > 0) pendingNext = setTimeout(go, waitMs);
    else go();
  }

  /** Typing a note cancels the wait: moving on would swap the card under the teacher's hands and drop the text. */
  function holdAdvance() {
    clearTimeout(pendingNext);
    waitingAt = null;
  }

  onDestroy(() => clearTimeout(pendingNext));

  async function mark(sid: string, m: Mark, advance = false, tendencyMayFollow = false) {
    if (!item) return;
    if (advance && autoNext && mode === "cards" && (m.value !== undefined || m.symbol)) moveOn(tendencyMayFollow ? TENDENCY_WAIT_MS : 0);
    else if (waitingAt === index) {
      clearTimeout(pendingNext);
      waitingAt = null;
    }
    offerUndo(await writer.mark(item, sid, m), nameOf(sid), m);
  }

  /** Every counting suggestion becomes a grade on the item's scale (grades keep two decimals, 0-15 points are whole), `takenFrom` remembering it; one Undo for all. */
  async function takeOverAll() {
    if (!item || !itemSuggestions) return;
    const { marks, skipped } = takeOverMarks(item, scheme, itemSuggestions, members.map((m) => m.student.id), entryOf);
    const undo = marks.length ? await writer.importMarks(item, marks) : null;
    const message = $t("gradebook.entry.takeOverAllDone", { count: marks.length, skipped });
    notice?.show({ message, action: undo ? { label: $t("gradebook.entry.undo"), onClick: () => void undo() } : undefined, timeoutMs: 6000, progress: true });
  }

  async function markTeam(teamId: string, m: Mark) {
    if (!item) return;
    // Only current members: a team's stored list may still hold students who left or were deleted.
    const current = members.filter((x) => isActive(x.enrolment)).map((x) => x.student.id);
    offerUndo(await writer.markTeam(item, teamId, m, current), item.teams?.find((x) => x.id === teamId)?.name ?? "", m);
  }

  function saveNote(sid: string, note: string) {
    if (item && (entryOf(sid)?.note ?? "") !== note) void writer.saveNote(item, sid, note);
  }

  const teamMark = (teamId: string) => {
    const team = item?.teams?.find((x) => x.id === teamId);
    const copy = writer.entries.find((e) => e.itemId === currentId && e.fromTeam === teamId && team?.memberIds.includes(e.studentId));
    return copy ? { value: copy.value, symbol: copy.symbol, tendency: copy.tendency } : {};
  };
</script>

<Modal open title={$t("gradebook.entry.title")} size="large" tall {onClose}>
  {#snippet status()}<SaveStatus status={writer.status} />{/snippet}
  <div class="flex h-full min-h-0 flex-col gap-4">
    <div class="flex flex-wrap items-end gap-3">
      <Field label={$t("gradebook.entry.item")} class="min-w-0 flex-1">
        {#snippet children({ id })}
          <Select {id} bind:value={currentId}>
            {#each items as it (it.id)}<option value={it.id}>{it.title}{it.date ? ` · ${$fmt.date(it.date)}` : ""}</option>{/each}
          </Select>
        {/snippet}
      </Field>
      {#if itemSuggestions}<Button variant="outlined" onClick={() => void takeOverAll()}>{$t("gradebook.takeOver.takeAll")}</Button>{/if}
      {#if item && onImport}<Button iconOnly variant="outlined" severity="secondary" icon={actionIcons.import} ariaLabel={$t("gradebook.import.open")} title={$t("gradebook.import.open")} onClick={() => item && onImport(item)} />{/if}
      {#if item && onSettings}<Button iconOnly variant="outlined" severity="secondary" icon={faGear} ariaLabel={$t("gradebook.entry.settings")} title={$t("gradebook.entry.settings")} onClick={() => item && onSettings(item)} />{/if}
      <div class="flex gap-1" role="group" aria-label={$t("gradebook.entry.mode")}>
        <Button iconOnly variant="outlined" severity="secondary" icon={faList} pressed={mode === "list"} ariaLabel={$t("gradebook.entry.list")} title={$t("gradebook.entry.list")} onClick={() => setMode("list")} />
        <Button iconOnly variant="outlined" severity="secondary" icon={faTableCellsLarge} pressed={mode === "cards"} ariaLabel={$t("gradebook.entry.cards")} title={$t("gradebook.entry.cards")} onClick={() => setMode("cards")} />
      </div>
    </div>

    {#if !item}
      <p class="m-0 text-muted">{$t("gradebook.entry.noItem")}</p>
    {:else if members.length === 0}
      <p class="m-0 text-muted">{$t("gradebook.entry.noStudents")}</p>
    {:else}
      {#if item.teams?.length}
        <section class="rounded-md border border-line p-3">
          <h3 class="mt-0 mb-2 text-base font-semibold">{$t("gradebook.entry.teams")}</h3>
          <ul class="m-0 flex list-none flex-col gap-3 p-0">
            {#each item.teams as team (team.id)}
              {@const tm = teamMark(team.id)}
              <li class="flex flex-col gap-1">
                <span class="text-sm font-semibold">{team.name} <span class="font-normal text-muted">({team.memberIds.filter((sid) => members.some((x) => x.student.id === sid && isActive(x.enrolment))).length})</span></span>
                <GradeValuePicker {scale} {scheme} size="sm" value={tm.value} symbol={tm.symbol} tendency={tm.tendency} maxPoints={item.maxPoints} label={team.name} onPick={(m) => markTeam(team.id, m)} />
              </li>
            {/each}
          </ul>
          <p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.entry.teamsHint")}</p>
        </section>
      {/if}

      {#if mode === "list"}
        <ul class="m-0 flex min-h-0 list-none flex-col divide-y divide-line overflow-y-auto p-0">
          {#each members as m (m.student.id)}
            {@const entry = entryOf(m.student.id)}
            {@const sugg = itemSuggestions?.get(m.student.id)}
            <li class="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:gap-4">
              <span class="min-w-0 font-medium sm:w-48 sm:shrink-0">
                {m.student.studentName}
                {#if entry?.fromTeam}<span class="ms-1 text-xs text-muted">{$t("gradebook.entry.fromTeam", { team: teamOf(item.teams, m.student.id)?.name ?? "" })}</span>{/if}
              </span>
              <GradeValuePicker {scale} {scheme} size="sm" value={entry?.value} symbol={entry?.symbol} tendency={entry?.tendency} maxPoints={item.maxPoints} label={m.student.studentName ?? ""} onPick={(v) => mark(m.student.id, v)} />
              {#if sugg}<ParticipationTakeOver {scheme} {item} suggestion={sugg} {entry} onTake={(taken) => mark(m.student.id, taken)} />{/if}
            </li>
          {/each}
        </ul>
      {:else if member}
        {@const entry = entryOf(member.student.id)}
        <div class="flex flex-col items-center gap-4 text-center">
          <div class="text-sm text-muted">{$t("gradebook.entry.position", { n: index + 1, total: members.length })}</div>
          <div class="text-2xl font-semibold">{member.student.studentName}</div>
          {#if entry?.fromTeam}<div class="text-sm text-muted">{$t("gradebook.entry.fromTeam", { team: teamOf(item.teams, member.student.id)?.name ?? "" })}</div>{/if}
          <div class="flex justify-center">
            <GradeValuePicker {scale} {scheme} value={entry?.value} symbol={entry?.symbol} tendency={entry?.tendency} maxPoints={item.maxPoints} label={member.student.studentName ?? ""} onPick={(v, more) => mark(member.student.id, v, true, more)} />
          </div>
          {#if memberSuggestion}<ParticipationTakeOver {scheme} {item} suggestion={memberSuggestion} {entry} onTake={(taken) => mark(member.student.id, taken)} />{/if}
          {#if waitingAt === index}<p class="m-0 text-sm text-muted" aria-live="polite">{$t("gradebook.entry.tendencyWait")}</p>{/if}
          {#key `${currentId}|${member.student.id}`}
            <Textarea
              value={entry?.note ?? ""}
              rows={2}
              class="w-full max-w-form"
              placeholder={$t("gradebook.entry.note")}
              aria-label={$t("gradebook.entry.note")}
              onfocus={holdAdvance}
              oninput={holdAdvance}
              onchange={(e: Event) => saveNote(member.student.id, (e.currentTarget as HTMLTextAreaElement).value.trim())}
            />
          {/key}
          <div class="flex w-full max-w-form items-center justify-between gap-2">
            <Button variant="outlined" icon={faChevronLeft} disabled={index === 0} onClick={() => (index = Math.max(0, index - 1))}>{$t("gradebook.entry.previous")}</Button>
            <Switch bind:checked={autoNext} label={$t("gradebook.entry.autoNext")} />
            <Button variant="outlined" iconRight={faChevronRight} disabled={index >= members.length - 1} onClick={() => (index = Math.min(members.length - 1, index + 1))}>{$t("gradebook.entry.next")}</Button>
          </div>
        </div>
      {/if}
    {/if}
  </div>
  <FloatingNotice bind:this={notice} placement="bottom" />
</Modal>
