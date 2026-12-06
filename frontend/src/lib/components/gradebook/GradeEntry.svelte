<script lang="ts">
  /** Entering grades for one item (issue #375), made for phones in the classroom: a list of the class with a value picker per row, or one student at a time as a card that moves on after each mark. Every mark saves at once. Shared by every item type until a type gets its own flow. */
  import { untrack } from "svelte";
  import { faChevronLeft, faChevronRight, faList, faTableCellsLarge, faPlus } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Field, Modal, SaveStatus, Select, Switch, Textarea } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import { today } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradeTendency, GradingScheme } from "#lib/db/schema";
  import { saveMark } from "#lib/gradebook/gradebookData";
  import { itemScale } from "#lib/gradebook/scales";
  import { defaultCategory, termOf } from "#lib/gradebook/schemes";
  import { teamEntries, teamOf } from "#lib/gradebook/teams";
  import { gradeEntryRepository, gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import type { AutosaveStatus } from "#lib/utils/autosave";
  import { safeLocalStorage } from "#lib/utils/storage";
  import GradeValuePicker from "./GradeValuePicker.svelte";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** Items that take typed grades (no exams). */
    items: readonly GradeItemRecord[];
    stored: ReadonlySet<string>;
    members: readonly CourseMember[];
    entries: readonly GradeEntryRecord[];
    itemId?: string;
    studentId?: string;
    key: CryptoKey | null;
    /** After every write: the item (now stored) and the grades as they are. */
    onChange: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;
    onClose: () => void;
  }

  let { courseId, scheme, items, stored, members, entries, itemId = undefined, studentId = undefined, key, onChange, onClose }: Props = $props();

  const MODE_KEY = "gradebook_entry_mode";
  // The dialog works on a copy taken when it opens; the page learns every write through `onChange`.
  const init = untrack(() => ({ items: [...items], stored: new Set(stored), entries: [...entries], itemId, studentId, members }));
  const savedMode = safeLocalStorage.getItem(MODE_KEY) === "cards" ? "cards" : "list";
  let mode = $state<"list" | "cards">(init.studentId ? "cards" : savedMode);
  let autoNext = $state(true);
  let localItems = $state.raw<GradeItemRecord[]>(init.items);
  let localStored = $state.raw<Set<string>>(init.stored);
  let localEntries = $state.raw<GradeEntryRecord[]>(init.entries);
  let currentId = $state(init.itemId ?? init.items[0]?.id ?? "");
  let index = $state(Math.max(0, init.members.findIndex((m) => m.student.id === init.studentId)));
  let saveState = $state<AutosaveStatus>({ state: "idle", error: "" });

  let item = $derived(localItems.find((i) => i.id === currentId));
  let scale = $derived(item ? itemScale(item, scheme) : scheme.scale);
  let member = $derived(members[index]);
  const entryOf = (sid: string) => localEntries.find((e) => e.itemId === currentId && e.studentId === sid);

  function setMode(next: "list" | "cards") {
    mode = next;
    safeLocalStorage.setItem(MODE_KEY, next);
  }

  /** A fresh oral grade for today, stored with its first mark. */
  function newOralItem() {
    const date = today();
    const fresh: GradeItemRecord = {
      id: crypto.randomUUID(),
      courseId,
      type: "oral",
      title: translate("gradebook.entry.oralTitle", { date: new Date(date).toLocaleDateString() }),
      date,
      termId: termOf(date, scheme.terms),
      categoryId: defaultCategory("oral", scheme),
      weight: 1,
    };
    localItems = [...localItems, fresh];
    currentId = fresh.id;
    index = 0;
  }

  let queue: Promise<void> = Promise.resolve();

  /** Writes run one after another, so each reads the grades the previous one left (two quick taps never make two grades). */
  function run(work: () => Promise<void>): Promise<void> {
    queue = queue.then(async () => {
      saveState = { state: "saving", error: "" };
      try {
        await work();
        saveState = { state: "saved", error: "" };
      } catch (err) {
        saveState = { state: "error", error: err instanceof Error ? err.message : String(err) };
      }
    });
    return queue;
  }

  function remember(saved: GradeItemRecord, next: GradeEntryRecord[]) {
    localStored = new Set([...localStored, saved.id]);
    localEntries = next;
    onChange(saved, next);
  }

  type Mark = { value?: number; symbol?: string; tendency?: GradeTendency };

  /** Writes one student's grade, built from the grade stored when the write runs. */
  const write = (sid: string, next: (current: GradeEntryRecord | undefined) => Mark & { note?: string }) =>
    run(async () => {
      const target = item;
      if (!target) return;
      const current = entryOf(sid);
      const saved = await saveMark(target, localStored, sid, next(current), current, key);
      const rest = localEntries.filter((e) => e !== current);
      remember(target, saved ? [...rest, saved] : rest);
    });

  /** A tapped mark replaces the grade and keeps its note. */
  const mark = (sid: string, m: Mark, advance = false) => {
    if (advance && autoNext && mode === "cards" && (m.value !== undefined || m.symbol)) index = Math.min(members.length - 1, index + 1);
    return write(sid, (current) => ({ value: m.value, symbol: m.symbol, tendency: m.tendency, note: current?.note }));
  };

  const markTeam = (teamId: string, m: Mark) =>
    run(async () => {
      const target = item;
      const team = target?.teams?.find((x) => x.id === teamId);
      if (!target || !team) return;
      if (!localStored.has(target.id)) await gradeItemRepository.save(target, key);
      const written = teamEntries(team, target.id, m, localEntries);
      for (const entry of written) await gradeEntryRepository.save(entry, key); // NOSONAR: one grade at a time, in team order
      const ids = new Set(written.map((e) => e.id));
      remember(target, [...localEntries.filter((e) => !ids.has(e.id)), ...written]);
    });

  /** A note keeps the grade; an emptied note is removed. */
  const saveNote = (sid: string, note: string) =>
    write(sid, (current) => ({ value: current?.value, symbol: current?.symbol, tendency: current?.tendency, note: note || undefined }));

  const teamMark = (teamId: string) => {
    const team = item?.teams?.find((x) => x.id === teamId);
    const copy = localEntries.find((e) => e.itemId === currentId && e.fromTeam === teamId && team?.memberIds.includes(e.studentId));
    return copy ? { value: copy.value, symbol: copy.symbol, tendency: copy.tendency } : {};
  };
</script>

<Modal open title={$t("gradebook.entry.title")} size="large" tall {onClose}>
  {#snippet status()}<SaveStatus status={saveState} />{/snippet}
  <div class="flex h-full min-h-0 flex-col gap-4">
    <div class="flex flex-wrap items-end gap-3">
      <Field label={$t("gradebook.entry.item")} class="min-w-0 flex-1">
        {#snippet children({ id })}
          <Select {id} bind:value={currentId}>
            {#each localItems as it (it.id)}<option value={it.id}>{it.title}{it.date ? ` · ${new Date(it.date).toLocaleDateString()}` : ""}</option>{/each}
          </Select>
        {/snippet}
      </Field>
      <Button variant="outlined" icon={faPlus} onClick={newOralItem}>{$t("gradebook.entry.newOral")}</Button>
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
                <span class="text-sm font-semibold">{team.name} <span class="font-normal text-muted">({team.memberIds.length})</span></span>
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
            <li class="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:gap-4">
              <span class="min-w-0 font-medium sm:w-48 sm:shrink-0">
                {m.student.studentName}
                {#if entry?.fromTeam}<span class="ms-1 text-xs text-muted">{$t("gradebook.entry.fromTeam", { team: teamOf(item.teams, m.student.id)?.name ?? "" })}</span>{/if}
              </span>
              <GradeValuePicker {scale} {scheme} size="sm" value={entry?.value} symbol={entry?.symbol} tendency={entry?.tendency} maxPoints={item.maxPoints} label={m.student.studentName ?? ""} onPick={(v) => mark(m.student.id, v)} />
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
            <GradeValuePicker {scale} {scheme} value={entry?.value} symbol={entry?.symbol} tendency={entry?.tendency} maxPoints={item.maxPoints} label={member.student.studentName ?? ""} onPick={(v) => mark(member.student.id, v, true)} />
          </div>
          {#key `${currentId}|${member.student.id}`}
            <Textarea
              value={entry?.note ?? ""}
              rows={2}
              class="w-full max-w-form"
              placeholder={$t("gradebook.entry.note")}
              aria-label={$t("gradebook.entry.note")}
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
</Modal>
