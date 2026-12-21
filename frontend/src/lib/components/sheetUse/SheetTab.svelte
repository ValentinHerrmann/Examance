<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** The criterion sheet of a presentation or project (issues #387, #437): the sheet as printed, a quick link to edit it in the library, another sheet while nothing is graded, library changes taken over one by one, and weights set for this use only. */
  import { faPen, faRightLeft, faScaleBalanced } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, ConfirmDialog } from "#lib/components/ui";
  import { getCriterionSheet, listCriterionSheets, createCriterionSheet, type CriterionSheet } from "#lib/api/criterionSheets";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { CourseScale, GradeEntryRecord, GradeItemRecord, RubricRow } from "#lib/db/schema";
  import { emptyRubric, gradeOf, levelsOf, rowsOf } from "#lib/gradebook/rubrics";
  import { resyncImpact, rowWeight, withRowWeights, type RubricChange } from "#lib/gradebook/rubricDiff";
  import RubricEditor from "#lib/components/rubrics/RubricEditor.svelte";
  import RubricSectionTable from "#lib/components/rubrics/RubricSectionTable.svelte";
  import SheetMarkdown from "#lib/components/rubrics/SheetMarkdown.svelte";
  import SheetPicker from "#lib/components/rubrics/SheetPicker.svelte";
  import ResyncPanel from "./ResyncPanel.svelte";

  interface Props {
    items: readonly GradeItemRecord[];
    /** Somebody has a grade on the use. */
    graded: boolean;
    readonly?: boolean;
    /** The use's sheet as the library has it now; null when gone or not loaded. */
    library: CriterionSheet | null;
    /** What differs from the library sheet (`diffRubric`). */
    changes: readonly RubricChange[];
    entries: readonly GradeEntryRecord[];
    members: readonly CourseMember[];
    /** The course scale results are whole grades on; unknown while loading. */
    scale: CourseScale | undefined;
    /** The library sheet was saved in the editor. */
    onLibrary: (sheet: CriterionSheet) => void;
    /** Puts *sheet* into the use's columns (recalculating given results); *dormant* rows stop counting. */
    onApply: (sheet: CriterionSheet, dormant?: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>) => Promise<void>;
    /** Stores the columns with weights set for this use (recalculating given results). */
    onWeights: (items: GradeItemRecord[]) => Promise<void>;
  }

  let { items, graded, readonly = false, library, changes, entries, members, scale, onLibrary, onApply, onWeights }: Props = $props();

  let snapshot = $derived(items[0]?.rubric);
  let editing = $state.raw<CriterionSheet | null>(null);
  let edited = $state.raw<CriterionSheet | null>(null);
  let picking = $state(false);
  let reviewing = $state(false);
  let sheets = $state.raw<CriterionSheet[] | null>(null);
  let chosen = $state("");
  let creating = $state(false);
  let busy = $state(false);
  let error = $state("");
  /** Weights being set for this use: new values, and rows going back to the sheet's. */
  let weighing = $state(false);
  let pending = $state.raw<Record<string, number>>({});
  let resets = $state.raw<string[]>([]);
  let confirmWeights = $state(false);


  async function edit() {
    if (!snapshot) return;
    error = "";
    try {
      editing = await getCriterionSheet(snapshot.sheetId);
    } catch (err) {
      error = $t("gradebook.sheetUse.sheetGone", { error: errorText(err) });
    }
  }

  /** Changes made in the editor follow at once while nothing is graded; after that they are reviewed change by change. */
  function closeEditor() {
    // A new sheet left untouched still becomes this use's sheet.
    const sheet = edited ?? (editing && editing.id !== snapshot?.sheetId ? editing : null);
    editing = null;
    edited = null;
    if (!sheet || (sheet.id === snapshot?.sheetId && JSON.stringify(sheet.content) === JSON.stringify(snapshot.content))) return;
    if (sheet.id === snapshot?.sheetId) onLibrary(sheet);
    if (graded) {
      reviewing = true;
      return;
    }
    void apply(sheet);
  }

  async function apply(sheet: CriterionSheet) {
    busy = true;
    error = "";
    try {
      await onApply(sheet);
      picking = false;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  async function openPicker() {
    picking = true;
    error = "";
    try {
      sheets = await listCriterionSheets();
      chosen = snapshot?.sheetId ?? "";
    } catch (err) {
      error = errorText(err);
    }
  }

  async function newSheet() {
    creating = true;
    try {
      const content = emptyRubric("points", { grade: $t("rubrics.defaults.grade"), section: $t("rubrics.defaults.section"), row: $t("rubrics.defaults.row") });
      editing = await createCriterionSheet($t("rubrics.defaults.name"), content);
      picking = false;
    } catch (err) {
      error = errorText(err);
    } finally {
      creating = false;
    }
  }

  function setWeight(row: RubricRow, value: number) {
    pending = { ...pending, [row.id]: value };
    resets = resets.filter((id) => id !== row.id);
  }

  function resetWeight(rowId: string) {
    const { [rowId]: _dropped, ...rest } = pending;
    pending = rest;
    if (snapshot?.adjusted?.includes(rowId)) resets = [...resets, rowId];
  }

  function stopWeighing() {
    weighing = false;
    pending = {};
    resets = [];
    confirmWeights = false;
  }

  /** Results that change on a graded use are confirmed first. */
  function askWeights() {
    if (graded && weightChanges) confirmWeights = true;
    else void saveWeights();
  }

  async function saveWeights() {
    busy = true;
    error = "";
    try {
      await onWeights(preview);
      stopWeighing();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
      confirmWeights = false;
    }
  }

  let chosenSheet = $derived(sheets?.find((s) => s.id === chosen));
  /** Library changes worth a notice: a weight set for this use is not one. */
  let notable = $derived(changes.filter((c) => !c.adjusted).length);
  /** The columns as they would be with the weights being set. */
  let preview = $derived(weighing ? withRowWeights(items, pending, resets, library?.content) : [...items]);
  let previewSnapshot = $derived(preview[0]?.rubric);
  let weightsDirty = $derived(Object.keys(pending).length > 0 || resets.length > 0);
  let weightChanges = $derived(weighing && previewSnapshot ? resyncImpact(items, entries, previewSnapshot.content, scale).changed.length : 0);
  /** Rows set for this use, with the sheet's own value when the library still has the row. */
  let adjustedRows = $derived.by(() => {
    const r = previewSnapshot;
    if (!r?.adjusted?.length) return [];
    const all = r.content.grades.flatMap((g) => rowsOf(g));
    const lib = library ? library.content.grades.flatMap((g) => rowsOf(g)) : [];
    return r.adjusted.flatMap((id) => {
      const row = all.find((x) => x.id === id);
      const own = lib.find((x) => x.id === id);
      return row ? [{ row, value: rowWeight(r.content, row), sheet: own && library ? rowWeight(library.content, own) : undefined }] : [];
    });
  });
</script>

<div class="@container flex flex-col gap-4">
  <div class="flex flex-wrap items-center gap-2">
    <h2 class="m-0 me-auto text-lg font-semibold">{snapshot?.sheetName}</h2>
    {#if !readonly && !weighing}
      <Button size="sm" variant="outlined" icon={faScaleBalanced} onClick={() => (weighing = true)}>{$t("gradebook.sheetUse.adjustWeights")}</Button>
      <Button size="sm" variant="outlined" icon={faPen} onClick={() => void edit()}>{$t("gradebook.sheetUse.editSheet")}</Button>
      {#if !graded}<Button size="sm" variant="outlined" icon={faRightLeft} onClick={() => void openPicker()}>{$t("gradebook.sheetUse.otherSheet")}</Button>{/if}
    {/if}
  </div>
  {#if !readonly}<p class="m-0 text-sm text-muted">{graded ? $t("gradebook.sheetUse.sheetGraded") : $t("gradebook.sheetUse.sheetFollows")}</p>{/if}
  {#if error}<Alert severity="danger">{error}</Alert>{/if}
  {#if !readonly && notable && library && !reviewing}
    <Alert severity="warning" title={$t("gradebook.sheetUse.libraryChanged", { count: notable })}>
      <p class="m-0">{$t("gradebook.sheetUse.libraryChangedText")}</p>
      {#snippet actions()}<Button size="sm" onClick={() => (reviewing = true)}>{$t("gradebook.sheetUse.reviewChanges")}</Button>{/snippet}
    </Alert>
  {/if}
  {#if reviewing && library && changes.length && !readonly}
    <ResyncPanel {items} {entries} {members} {library} {changes} {scale} onApply={(sheet, dormant) => onApply(sheet, dormant)} onClose={() => (reviewing = false)} />
  {/if}
  {#if picking}
    <section class="rounded-xl border border-line p-3">
      <SheetPicker {sheets} {chosen} {creating} onChoose={(id) => (chosen = id)} onNew={() => void newSheet()} onRetry={() => void openPicker()} />
      <div class="mt-3 flex justify-end gap-2">
        <Button variant="outlined" severity="secondary" onClick={() => (picking = false)}>{$t("common.cancel")}</Button>
        <Button loading={busy} disabled={!chosenSheet || chosenSheet.id === snapshot?.sheetId} onClick={() => chosenSheet && void apply(chosenSheet)}>{$t("gradebook.sheetUse.useSheet")}</Button>
      </div>
    </section>
  {/if}
  {#if weighing}
    <section class="flex flex-col gap-2 rounded-xl border border-line p-3" aria-label={$t("gradebook.sheetUse.adjustWeights")}>
      <p class="m-0 text-sm">{previewSnapshot?.content.mode === "points" ? $t("gradebook.sheetUse.weightsFactorHint") : $t("gradebook.sheetUse.weightsHint")}</p>
      {#if adjustedRows.length}
        <ul class="m-0 ps-5 text-sm">
          {#each adjustedRows as { row, value, sheet } (row.id)}
            <li class="flex flex-wrap items-baseline gap-x-2">
              <span>{row.title}: <span class="font-semibold tabular-nums">{value}</span>{#if sheet !== undefined} <span class="text-muted">({$t("gradebook.sheetUse.sheetValue", { value: sheet })})</span>{/if}</span>
              {#if library}<Button size="sm" variant="text" disabled={busy} onClick={() => resetWeight(row.id)}>{$t("gradebook.sheetUse.resetWeight")}</Button>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if weightChanges}<Alert severity="info">{$t("gradebook.resync.changed", { count: weightChanges })}</Alert>{/if}
      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="outlined" severity="secondary" disabled={busy} onClick={stopWeighing}>{$t("common.cancel")}</Button>
        <Button loading={busy} disabled={!weightsDirty} onClick={askWeights}>{$t("gradebook.sheetUse.saveWeights")}</Button>
      </div>
    </section>
  {/if}

  {#if previewSnapshot}
    {#if previewSnapshot.content.intro}<SheetMarkdown text={previewSnapshot.content.intro} class="text-sm" />{/if}
    {#each preview as item (item.id)}
      {@const grade = item.rubric ? gradeOf(item.rubric.content, item.rubric.gradeId) : undefined}
      {#if grade && item.rubric}
        <section class="flex flex-col gap-3">
          {#if preview.length > 1}<h3 class="m-0 border-b border-line pb-1 text-base font-semibold">{grade.title}</h3>{/if}
          {#each grade.sections as section, si (section.id)}
            <RubricSectionTable
              {section}
              mode={item.rubric.content.mode}
              levels={levelsOf(item.rubric.content)}
              first={si === 0}
              last={si === grade.sections.length - 1}
              removable={false}
              readonly
              onWeight={weighing ? setWeight : undefined}
              adjusted={item.rubric.adjusted}
              onChange={() => {}}
              onMove={() => {}}
              onRemove={() => {}}
              newRow={() => section.rows[0]}
            />
          {/each}
        </section>
      {/if}
    {/each}
  {/if}
</div>

{#if editing}
  <RubricEditor sheet={editing} onSaved={(sheet) => (edited = sheet)} onClose={closeEditor} />
{/if}
<ConfirmDialog
  open={confirmWeights}
  title={$t("gradebook.sheetUse.saveWeights")}
  message={$t("gradebook.resync.changed", { count: weightChanges })}
  confirmText={$t("gradebook.sheetUse.saveWeights")}
  cancelText={$t("common.cancel")}
  {busy}
  onConfirm={() => void saveWeights()}
  onCancel={() => (confirmWeights = false)}
/>
