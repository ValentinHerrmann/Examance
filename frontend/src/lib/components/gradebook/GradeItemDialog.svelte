<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Create or edit one graded item of a course (issue #375): title, type, category, date and term, how it is marked, its weight and groups. An exam's item only takes the gradebook settings; its title and grades come from the exam. `inline` renders the form without a dialog (the settings tab of a presentation's or collected grade's page, issues #387, #443). */
  import { untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Button, Checkbox, ConfirmDialog, Field, Modal, Select, Switch, TextInput, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradeItemScale, GradeItemType, GradeTeam, GradingKeyConfig, GradingScheme } from "#lib/db/schema";
  import { getPresetCutoffs } from "#lib/analytics/gradingKey";
  import { ITEM_TYPES, defaultCategory, itemCategory, itemTerm, termOf, termRange } from "#lib/gradebook/schemes";
  import { checkColumnDelete, deleteGradeColumn } from "#lib/gradebook/deleteGradeItems";
  import { DeleteQuestion } from "#lib/gradebook/deleteQuestion.svelte";
  import { saveGradeItem, scaleChangeAllowed } from "#lib/gradebook/gradebookData";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { today } from "#lib/courses/courseRoster";
  import { moduleOn } from "#lib/modules/modules";
  import GradingKeyEditor from "#lib/components/GradingKeyEditor.svelte";
  import InlineFrame from "./InlineFrame.svelte";
  import PlanBoard from "./PlanBoard.svelte";

  interface Props {
    courseId: string;
    courseTitle: string;
    scheme: GradingScheme;
    /** The course's first school year (`courseStartYear`), so dates find their term in a course over several years. */
    startYear?: number | null;
    /** Absent: a new item. */
    item?: GradeItemRecord;
    members: readonly CourseMember[];
    key: CryptoKey | null;
    /** The course's grades: a scale change converts this item's, or is refused when it cannot. */
    entries: readonly GradeEntryRecord[];
    /** Saved, with all grades as they are now (converted when the scale changed). */
    onSaved: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;
    onDeleted?: (itemId: string) => void;
    onClose?: () => void;
    /** The form in place, without the dialog and its Cancel button. */
    inline?: boolean;
  }

  let { courseId, courseTitle, scheme, startYear = null, item = undefined, members, key, entries, onSaved, onDeleted = undefined, onClose = undefined, inline = false }: Props = $props();


  // Local edit buffer, snapshotted on save; a snapshot, since structuredClone (and IndexedDB) refuse Svelte proxies.
  const start: GradeItemRecord = untrack(() => $state.snapshot(item) ?? { id: crypto.randomUUID(), courseId, type: "oral", date: today() });
  const initialScheme = untrack(() => scheme);
  const initialStartYear = untrack(() => startYear);
  let draft = $state({
    title: start.title ?? "",
    type: start.type ?? "oral",
    customType: start.customType ?? "",
    categoryId: itemCategory(start, initialScheme) ?? "",
    date: start.date ?? "",
    termId: itemTerm(start, initialScheme, initialStartYear) ?? "",
    scale: start.scale ?? "course",
    maxPoints: start.maxPoints ? String(start.maxPoints) : "",
    // Deep edit buffer: GradingKeyEditor mutates it (presets and custom thresholds).
    gradingKey: (start.gradingKey ?? { preset: "linear_50", cutoffs: getPresetCutoffs("linear_50") }) as GradingKeyConfig,
    weight: String(start.weight ?? 1),
    excluded: !!start.excluded,
    collect: !!start.participation,
    from: start.participation?.from ?? "",
    to: start.participation?.to ?? "",
    minEntries: start.participation?.minEntries ? String(start.participation.minEntries) : "",
  });
  /** The key the form opened with: a sheet use takes the form's key only once it was changed here. */
  const openedKey = untrack(() => JSON.stringify($state.snapshot(draft.gradingKey)));
  let teams = $state.raw<GradeTeam[]>(start.teams ?? []);
  let termTouched = $state(!!start.termId);
  let busy = $state(false);
  let error = $state("");
  const deletion = new DeleteQuestion(() => checkColumnDelete(item!, key));

  /** The dialog, or the same form in place. */
  const Frame = untrack(() => (inline ? InlineFrame : Modal));
  let isExam = $derived(start.type === "exam");
  /** A column made from a criterion sheet: scale and maximum come from the sheet. */
  let fromSheet = $derived(!!start.rubric);
  /** A collected grade (issue #443): its type and scale are fixed, its key turns the percentage into a grade. */
  let isCollected = $derived(!!start.collected);
  let modalTitle = $derived.by(() => {
    if (!item) return $t("gradebook.item.newTitle");
    return isExam ? $t("gradebook.item.examTitle", { title: start.title ?? "" }) : $t("gradebook.item.editTitle");
  });
  let resolvedScale = $derived(draft.scale === "course" ? scheme.scale : draft.scale);
  /** Raw points and collected grades read a percentage through the item's own key. */
  let keyed = $derived(!isExam && (resolvedScale === "raw" || isCollected));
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
    if (!termTouched) draft.termId = termOf(date, scheme.terms, startYear) ?? draft.termId;
  }

  /** Turning collection on starts with the term of the item's date (or today). */
  function setCollect(on: boolean) {
    draft.collect = on;
    if (on && !draft.from) Object.assign(draft, termRange(draft.date || today(), scheme.terms, startYear));
  }

  /** A collecting item sits in the term of its start; an exam's term stays derived from its date until one is chosen here. */
  function termToSave(chosen: string, from: string | undefined): string | undefined {
    if (from) return termOf(from, scheme.terms, startYear) || undefined;
    return (isExam && !termTouched ? start.termId : chosen) || undefined;
  }

  async function save() {
    busy = true;
    error = "";
    try {
      const d = $state.snapshot(draft);
      const range = collecting ? { from: d.from, to: d.to, minEntries: minEntries ?? undefined } : undefined;
      // The latest item, not the one the form opened with: a plan saved meanwhile (inline form) must survive.
      const base: GradeItemRecord = item ? $state.snapshot(item) : start;
      // Date and term only when edited here: the plan tab may have moved them since the form opened (#465).
      const dated = !item || !!range || d.date !== (start.date ?? "") || d.termId !== (itemTerm(start, initialScheme, initialStartYear) ?? "");
      // An exam's date comes from the exam.
      let date = dated ? (range?.from ?? d.date) || undefined : base.date;
      if (isExam) date = undefined;
      // A sheet use's scale and maximum follow its sheet and row weights, never this form; its key only when edited here.
      const keyEdited = keyed && scheme.scale === "grades" && JSON.stringify(d.gradingKey) !== openedKey;
      const scoring = fromSheet
        ? { scale: base.scale, maxPoints: base.maxPoints, gradingKey: keyEdited ? d.gradingKey : base.gradingKey }
        : {
            scale: isExam ? undefined : d.scale,
            maxPoints: d.scale === "raw" ? (maxPoints ?? undefined) : undefined,
            gradingKey: (d.scale === "raw" || isCollected) && scheme.scale === "grades" ? d.gradingKey : undefined,
          };
      const next: GradeItemRecord = {
        ...base,
        title: isExam ? base.title : d.title.trim(),
        type: d.type,
        customType: d.type === "other" ? d.customType.trim() || undefined : undefined,
        categoryId: d.categoryId || undefined,
        // An exam's term only once chosen here, so moving the exam moves it.
        date,
        termId: isExam || dated ? termToSave(d.termId, range?.from) : base.termId,
        participation: range,
        ...scoring,
        weight: weight ?? 1,
        excluded: d.excluded || undefined,
        // A sheet use's groups belong to its plan, written by `saveSheetPlan`.
        teams: base.rubric ? base.teams : teams.filter((team) => team.memberIds.length > 0),
      };
      onSaved(next, await saveGradeItem(next, item, scheme, entries, key));
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  const remove = () =>
    deletion.confirm(async (waiting) => {
      if (!item) return;
      await deleteGradeColumn(item, key, courseTitle, waiting);
      onDeleted?.(item.id);
    });
</script>

{#snippet buttons()}
    {#if item && !isExam && onDeleted}
      <Button variant="text" severity="danger" icon={actionIcons.delete} class="me-auto" disabled={busy || deletion.busy} onClick={deletion.ask}>{$t("gradebook.item.delete")}</Button>
    {/if}
    {#if !inline}<Button variant="outlined" severity="secondary" onClick={() => onClose?.()}>{$t("common.cancel")}</Button>{/if}
    <Button loading={busy} disabled={invalid || busy} onClick={save}>{item ? $t("common.save") : $t("gradebook.item.create")}</Button>
{/snippet}

<Frame open title={modalTitle} size="medium" onClose={() => onClose?.()} error={error || (deletion.open ? "" : deletion.error)} footer={buttons}>
  <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
    {#if isExam}
      <p class="m-0 text-sm text-muted @md:col-span-2">{$t("gradebook.item.examNote")}</p>
    {:else}
      <Field label={$t("gradebook.item.title")} required class="@md:col-span-2">
        {#snippet children({ id })}<TextInput {id} bind:value={draft.title} placeholder={$t("gradebook.item.titlePlaceholder")} />{/snippet}
      </Field>
      {#if !isCollected}
        <Field label={$t("gradebook.item.type")}>
          {#snippet children({ id })}
            <Select {id} value={draft.type} onchange={(e: Event) => setType((e.currentTarget as HTMLSelectElement).value as GradeItemType)}>
              {#each ITEM_TYPES as type (type)}<option value={type}>{$t(`gradebook.types.${type}`)}</option>{/each}
            </Select>
          {/snippet}
        </Field>
      {/if}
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
    <!-- Collecting from notes needs the participation module (issue #219); an item that already collects keeps its switch. -->
    {#if !isExam && draft.type === "oral" && ($moduleOn("participation") || draft.collect)}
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
    {#if fromSheet}
      <p class="m-0 text-sm text-muted @md:col-span-2">{$t("gradebook.rubric.sheetNote", { name: start.rubric?.sheetName ?? "" })}</p>
    {/if}
    {#if !isExam && !fromSheet && !isCollected}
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
    {#if !isExam && resolvedScale === "raw" && !fromSheet && !isCollected}
      <Field label={$t("gradebook.item.maxPoints")}>
        {#snippet children({ id })}<TextInput {id} bind:value={draft.maxPoints} inputmode="decimal" invalid={!(maxPoints && maxPoints > 0)} />{/snippet}
      </Field>
    {/if}
    {#if keyed && scheme.scale !== "grades"}
      <p class="m-0 self-end text-sm text-muted">{$t("gradebook.item.pointsKey")}</p>
    {/if}
    {#if keyed && scheme.scale === "grades"}
      <!-- The one grading key editor (exams use it too): presets and custom thresholds. -->
      <div class="@md:col-span-2"><GradingKeyEditor heading bind:gradingKey={draft.gradingKey} /></div>
    {/if}
    <div class="@md:col-span-2">
      <Switch bind:checked={draft.excluded} label={$t("gradebook.item.excluded")} />
    </div>
  </div>

  {#if !isExam && !fromSheet && (draft.type === "presentation" || draft.type === "project" || teams.length > 0)}
    <section class="mt-6">
      <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.teams.title")}</h3>
      <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.teams.hint")}</p>
      <PlanBoard plan={{ teams, schedule: [] }} {members} exportName={draft.title} {courseId} artemisExport onChange={(next) => (teams = next.teams)} />
    </section>
  {/if}
</Frame>

<ConfirmDialog
  open={deletion.open}
  title={$t("gradebook.item.deleteTitle")}
  message={$t("gradebook.item.deleteMessage", { title: start.title ?? "", days: TRASH_DAYS }) + (deletion.check.endsLinks ? ` ${$t("gradebook.sheetUse.lastColumnLinks")} ${deletion.waitingText}` : "")}
  confirmText={$t("gradebook.item.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  busy={deletion.busy}
  error={deletion.error}
  onConfirm={remove}
  onCancel={deletion.cancel}
/>
