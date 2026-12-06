<script lang="ts">
  /** Create or edit one graded item of a course (issue #375): title, type, category, date and term, how it is marked, its weight and teams. An exam's item only takes the gradebook settings; its title and grades come from the exam. */
  import { untrack } from "svelte";
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Checkbox, ConfirmDialog, Field, Modal, Select, Switch, TextInput, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradeItemScale, GradeItemType, GradingKeyConfig, GradingScheme } from "#lib/db/schema";
  import { getPresetCutoffs } from "#lib/analytics/gradingKey";
  import { ITEM_TYPES, defaultCategory, itemCategory, itemTerm, termOf, termRange } from "#lib/gradebook/schemes";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { saveGradeItem, scaleChangeAllowed } from "#lib/gradebook/gradebookData";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { today } from "#lib/courses/courseRoster";

  interface Props {
    courseId: string;
    courseTitle: string;
    scheme: GradingScheme;
    /** Absent: a new item. */
    item?: GradeItemRecord;
    members: readonly CourseMember[];
    key: CryptoKey | null;
    /** The course's grades: a scale change converts this item's, or is refused when it cannot. */
    entries: readonly GradeEntryRecord[];
    /** Saved, with all grades as they are now (converted when the scale changed). */
    onSaved: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;
    onDeleted?: (itemId: string) => void;
    onClose: () => void;
  }

  let { courseId, courseTitle, scheme, item = undefined, members, key, entries, onSaved, onDeleted = undefined, onClose }: Props = $props();

  type KeyPreset = Exclude<GradingKeyConfig["preset"], "custom">;
  const KEY_PRESETS: KeyPreset[] = ["linear_50", "linear_40", "even_split"];

  // Local edit buffer, snapshotted on save.
  const start: GradeItemRecord = untrack(() => item ?? { id: crypto.randomUUID(), courseId, type: "oral", date: today() });
  const initialScheme = untrack(() => scheme);
  let draft = $state({
    title: start.title ?? "",
    type: start.type ?? "oral",
    customType: start.customType ?? "",
    categoryId: itemCategory(start, initialScheme) ?? "",
    date: start.date ?? "",
    termId: itemTerm(start, initialScheme) ?? "",
    scale: start.scale ?? "course",
    maxPoints: start.maxPoints ? String(start.maxPoints) : "",
    keyPreset: (start.gradingKey?.preset && start.gradingKey.preset !== "custom" ? start.gradingKey.preset : "linear_50") as KeyPreset,
    weight: String(start.weight ?? 1),
    excluded: !!start.excluded,
    teams: structuredClone(start.teams ?? []),
    collect: !!start.participation,
    from: start.participation?.from ?? "",
    to: start.participation?.to ?? "",
    minEntries: start.participation?.minEntries ? String(start.participation.minEntries) : "",
  });
  let termTouched = $state(!!start.termId);
  let busy = $state(false);
  let error = $state("");
  let confirmDelete = $state(false);

  let isExam = $derived(start.type === "exam");
  let modalTitle = $derived.by(() => {
    if (!item) return $t("gradebook.item.newTitle");
    return isExam ? $t("gradebook.item.examTitle", { title: start.title ?? "" }) : $t("gradebook.item.editTitle");
  });
  let resolvedScale = $derived(draft.scale === "course" ? scheme.scale : draft.scale);
  let weight = $derived(parseDecimal(draft.weight));
  let maxPoints = $derived(parseDecimal(draft.maxPoints));
  let scaleBlocked = $derived(!!item && !isExam && !scaleChangeAllowed(item, { scale: draft.scale }, scheme, entries));
  /** Only an oral item collects from the participation notes. */
  let collecting = $derived(!isExam && draft.type === "oral" && draft.collect);
  /** An empty field means no minimum; anything else must be a whole number from 1. */
  let minEntries = $derived(/^\d+$/.test(draft.minEntries.trim()) ? Number(draft.minEntries.trim()) : null);
  let rangeInvalid = $derived(collecting && (!draft.from || !draft.to || draft.from > draft.to || (draft.minEntries.trim() !== "" && !minEntries)));
  let invalid = $derived(
    scaleBlocked || rangeInvalid || (!isExam && !draft.title.trim()) || weight === null || weight < 0 || (draft.scale === "raw" && !(maxPoints && maxPoints > 0))
  );
  let scales = $derived<GradeItemScale[]>(["course", scheme.scale === "grades" ? "points15" : "grades", "raw", "symbols"]);

  function setType(type: GradeItemType) {
    const wasDefault = draft.categoryId === defaultCategory(draft.type, scheme);
    draft.type = type;
    if (wasDefault) draft.categoryId = defaultCategory(type, scheme) ?? draft.categoryId;
  }

  function setDate(date: string) {
    draft.date = date;
    if (!termTouched) draft.termId = termOf(date, scheme.terms) ?? draft.termId;
  }

  /** Turning collection on starts with the term of the item's date (or today). */
  function setCollect(on: boolean) {
    draft.collect = on;
    if (on && !draft.from) Object.assign(draft, termRange(draft.date || today(), scheme.terms));
  }

  function addTeam() {
    draft.teams = [...draft.teams, { id: crypto.randomUUID(), name: $t("gradebook.item.teamName", { n: draft.teams.length + 1 }), memberIds: [] }];
  }

  function toggleMember(teamId: string, studentId: string, on: boolean) {
    // A student is in at most one team of an item.
    // A student belongs to one team at most, so ticking moves them.
    draft.teams = draft.teams.map((team) => {
      const others = team.memberIds.filter((id) => id !== studentId);
      return { ...team, memberIds: team.id === teamId && on ? [...others, studentId] : others };
    });
  }

  /** A collecting item sits in the term of its start; an exam's term stays derived from its date until one is chosen here. */
  function termToSave(chosen: string, from: string | undefined): string | undefined {
    if (from) return termOf(from, scheme.terms) || undefined;
    return (isExam && !termTouched ? start.termId : chosen) || undefined;
  }

  async function save() {
    busy = true;
    error = "";
    try {
      const d = $state.snapshot(draft);
      const range = collecting ? { from: d.from, to: d.to, minEntries: minEntries ?? undefined } : undefined;
      const next: GradeItemRecord = {
        ...start,
        title: isExam ? start.title : d.title.trim(),
        type: d.type,
        customType: d.type === "other" ? d.customType.trim() || undefined : undefined,
        categoryId: d.categoryId || undefined,
        // An exam's date comes from the exam; its term only once chosen here, so moving the exam moves it.
        date: isExam ? undefined : (range?.from ?? d.date) || undefined,
        termId: termToSave(d.termId, range?.from),
        participation: range,
        scale: isExam ? undefined : d.scale,
        maxPoints: d.scale === "raw" ? (maxPoints ?? undefined) : undefined,
        gradingKey: d.scale === "raw" && scheme.scale === "grades" ? { preset: d.keyPreset, cutoffs: getPresetCutoffs(d.keyPreset) } : undefined,
        weight: weight ?? 1,
        excluded: d.excluded || undefined,
        teams: d.teams.filter((team) => team.memberIds.length > 0),
      };
      onSaved(next, await saveGradeItem(next, item, scheme, entries, key));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  async function remove() {
    if (!item) return;
    busy = true;
    try {
      await gradeItemRepository.delete(item.id, { group: newTrashGroup() }, courseTitle);
      confirmDelete = false;
      onDeleted?.(item.id);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open title={modalTitle} size="medium" {onClose} {error}>
  <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
    {#if isExam}
      <p class="m-0 text-sm text-muted @md:col-span-2">{$t("gradebook.item.examNote")}</p>
    {:else}
      <Field label={$t("gradebook.item.title")} required class="@md:col-span-2">
        {#snippet children({ id })}<TextInput {id} bind:value={draft.title} placeholder={$t("gradebook.item.titlePlaceholder")} />{/snippet}
      </Field>
      <Field label={$t("gradebook.item.type")}>
        {#snippet children({ id })}
          <Select {id} value={draft.type} onchange={(e: Event) => setType((e.currentTarget as HTMLSelectElement).value as GradeItemType)}>
            {#each ITEM_TYPES as type (type)}<option value={type}>{$t(`gradebook.types.${type}`)}</option>{/each}
          </Select>
        {/snippet}
      </Field>
      {#if draft.type === "other"}
        <Field label={$t("gradebook.item.customType")}>
          {#snippet children({ id })}<TextInput {id} bind:value={draft.customType} />{/snippet}
        </Field>
      {/if}
    {/if}
    <Field label={$t("gradebook.item.category")}>
      {#snippet children({ id })}
        <Select {id} bind:value={draft.categoryId}>
          {#each scheme.categories as cat (cat.id)}<option value={cat.id}>{cat.name}</option>{/each}
        </Select>
      {/snippet}
    </Field>
    <Field label={$t("gradebook.item.weight")} info={$t("gradebook.item.weightInfo")}>
      {#snippet children({ id })}<TextInput {id} bind:value={draft.weight} inputmode="decimal" invalid={weight === null || weight < 0} />{/snippet}
    </Field>
    {#if !isExam && draft.type === "oral"}
      <div class="@md:col-span-2">
        <Checkbox checked={draft.collect} label={$t("gradebook.item.collect")} onChange={setCollect} />
        <p class="mt-1 mb-0 text-sm text-muted">{$t("gradebook.item.collectHint")}</p>
      </div>
    {/if}
    {#if collecting}
      <Field label={$t("gradebook.item.from")} required>
        {#snippet children({ id })}<TextInput {id} type="date" bind:value={draft.from} invalid={!draft.from || draft.from > draft.to} />{/snippet}
      </Field>
      <Field label={$t("gradebook.item.to")} required>
        {#snippet children({ id })}<TextInput {id} type="date" bind:value={draft.to} invalid={!draft.to || draft.from > draft.to} />{/snippet}
      </Field>
      <Field label={$t("gradebook.item.minEntries")} info={$t("gradebook.item.minEntriesInfo")}>
        {#snippet children({ id })}<TextInput {id} bind:value={draft.minEntries} inputmode="numeric" invalid={draft.minEntries.trim() !== "" && !minEntries} />{/snippet}
      </Field>
    {:else}
      {#if !isExam}
        <Field label={$t("gradebook.item.date")}>
          {#snippet children({ id })}<TextInput {id} type="date" value={draft.date} onchange={(e: Event) => setDate((e.currentTarget as HTMLInputElement).value)} />{/snippet}
        </Field>
      {/if}
      <Field label={$t("gradebook.item.term")}>
        {#snippet children({ id })}
          <Select {id} bind:value={draft.termId} onchange={() => (termTouched = true)}>
            {#each scheme.terms as term (term.id)}<option value={term.id}>{term.name}</option>{/each}
          </Select>
        {/snippet}
      </Field>
    {/if}
    {#if !isExam}
      <Field label={$t("gradebook.item.scale")} info={$t("gradebook.item.scaleInfo")}>
        {#snippet children({ id })}
          <Select {id} bind:value={draft.scale}>
            {#each scales as scale (scale)}
              <option value={scale}>{scale === "course" ? $t("gradebook.scale.course", { scale: $t(`gradebook.scale.${scheme.scale}`) }) : $t(`gradebook.scale.${scale}`)}</option>
            {/each}
          </Select>
        {/snippet}
      </Field>
      {#if scaleBlocked}<p class="m-0 text-sm text-danger-fg" role="alert">{$t("gradebook.item.scaleBlocked")}</p>{/if}
    {/if}
    {#if !isExam && resolvedScale === "raw"}
      <Field label={$t("gradebook.item.maxPoints")}>
        {#snippet children({ id })}<TextInput {id} bind:value={draft.maxPoints} inputmode="decimal" invalid={!(maxPoints && maxPoints > 0)} />{/snippet}
      </Field>
      {#if scheme.scale === "grades"}
        <Field label={$t("gradebook.item.gradingKey")} info={$t("gradebook.item.gradingKeyInfo")}>
          {#snippet children({ id })}
            <Select {id} bind:value={draft.keyPreset}>
              {#each KEY_PRESETS as preset (preset)}<option value={preset}>{$t(`gradebook.keyPresets.${preset}`)}</option>{/each}
            </Select>
          {/snippet}
        </Field>
      {:else}
        <p class="m-0 self-end text-sm text-muted">{$t("gradebook.item.pointsKey")}</p>
      {/if}
    {/if}
    <div class="@md:col-span-2">
      <Switch bind:checked={draft.excluded} label={$t("gradebook.item.excluded")} />
    </div>
  </div>

  {#if !isExam && (draft.type === "presentation" || draft.type === "project" || draft.teams.length > 0)}
    <section class="mt-6">
      <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.item.teams")}</h3>
      <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.item.teamsHint")}</p>
      {#each draft.teams as team (team.id)}
        <div class="mb-3 rounded-md border border-line p-3">
          <div class="mb-2 flex items-center gap-2">
            <TextInput bind:value={team.name} size="sm" class="min-w-0 flex-1" aria-label={$t("gradebook.item.teamNameLabel")} />
            <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={$t("gradebook.item.removeTeam")} onClick={() => (draft.teams = draft.teams.filter((x) => x.id !== team.id))} />
          </div>
          <div class="grid grid-cols-1 gap-1 @md:grid-cols-2">
            {#each members as m (m.student.id)}
              <Checkbox checked={team.memberIds.includes(m.student.id)} label={m.student.studentName ?? ""} onChange={(on) => toggleMember(team.id, m.student.id, on)} />
            {/each}
          </div>
        </div>
      {/each}
      <Button size="sm" variant="text" icon={faPlus} onClick={addTeam}>{$t("gradebook.item.addTeam")}</Button>
    </section>
  {/if}

  {#snippet footer()}
    {#if item && !isExam && onDeleted}
      <Button variant="text" severity="danger" icon={actionIcons.delete} class="me-auto" onClick={() => (confirmDelete = true)}>{$t("gradebook.item.delete")}</Button>
    {/if}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={invalid || busy} onClick={save}>{item ? $t("common.save") : $t("gradebook.item.create")}</Button>
  {/snippet}
</Modal>

<ConfirmDialog
  open={confirmDelete}
  title={$t("gradebook.item.deleteTitle")}
  message={$t("gradebook.item.deleteMessage", { title: start.title ?? "", days: TRASH_DAYS })}
  confirmText={$t("gradebook.item.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={remove}
  onCancel={() => (confirmDelete = false)}
/>
