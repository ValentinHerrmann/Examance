<script lang="ts">
  /** The criterion sheet of a presentation or project (issue #387): the sheet as printed, a quick link to edit it in the library and, while nothing is graded, another sheet. A sheet edited after the first grade is only taken over on request, because results are recalculated. */
  import { faPen, faRightLeft } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, ConfirmDialog } from "#lib/components/ui";
  import { getCriterionSheet, listCriterionSheets, createCriterionSheet, type CriterionSheet } from "#lib/api/criterionSheets";
  import type { GradeItemRecord } from "#lib/db/schema";
  import { emptyRubric, gradeOf, levelsOf } from "#lib/gradebook/rubrics";
  import RubricEditor from "#lib/components/rubrics/RubricEditor.svelte";
  import RubricSectionTable from "#lib/components/rubrics/RubricSectionTable.svelte";
  import SheetPicker from "#lib/components/rubrics/SheetPicker.svelte";

  interface Props {
    items: readonly GradeItemRecord[];
    /** Somebody has a grade on the use. */
    graded: boolean;
    readonly?: boolean;
    /** Puts *sheet* into the use's columns (recalculating given results). */
    onApply: (sheet: CriterionSheet) => Promise<void>;
  }

  let { items, graded, readonly = false, onApply }: Props = $props();

  let snapshot = $derived(items[0]?.rubric);
  let editing = $state.raw<CriterionSheet | null>(null);
  let edited = $state.raw<CriterionSheet | null>(null);
  let picking = $state(false);
  let sheets = $state.raw<CriterionSheet[] | null>(null);
  let chosen = $state("");
  let creating = $state(false);
  let busy = $state(false);
  let error = $state("");
  let confirm = $state(false);

  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

  async function edit() {
    if (!snapshot) return;
    error = "";
    try {
      editing = await getCriterionSheet(snapshot.sheetId);
    } catch (err) {
      error = $t("gradebook.sheetUse.sheetGone", { error: message(err) });
    }
  }

  /** Changes made in the editor follow at once while nothing is graded; after that they wait for "Take over". */
  function closeEditor() {
    // A new sheet left untouched still becomes this use's sheet.
    const sheet = edited ?? (editing && editing.id !== snapshot?.sheetId ? editing : null);
    editing = null;
    edited = null;
    if (!sheet || (sheet.id === snapshot?.sheetId && JSON.stringify(sheet.content) === JSON.stringify(snapshot.content))) return;
    if (graded) {
      edited = sheet;
      return;
    }
    void apply(sheet);
  }

  async function apply(sheet: CriterionSheet) {
    busy = true;
    error = "";
    try {
      await onApply(sheet);
      edited = null;
      picking = false;
    } catch (err) {
      error = message(err);
    } finally {
      busy = false;
      confirm = false;
    }
  }

  async function openPicker() {
    picking = true;
    error = "";
    try {
      sheets = await listCriterionSheets();
      chosen = snapshot?.sheetId ?? "";
    } catch (err) {
      error = message(err);
    }
  }

  async function newSheet() {
    creating = true;
    try {
      const content = emptyRubric("points", { grade: $t("rubrics.defaults.grade"), section: $t("rubrics.defaults.section"), row: $t("rubrics.defaults.row") });
      editing = await createCriterionSheet($t("rubrics.defaults.name"), content);
      picking = false;
    } catch (err) {
      error = message(err);
    } finally {
      creating = false;
    }
  }

  let chosenSheet = $derived(sheets?.find((s) => s.id === chosen));
  let tooMany = $derived(graded && !!edited && edited.content.grades.length !== items.length);
</script>

<div class="@container flex flex-col gap-4">
  <div class="flex flex-wrap items-center gap-2">
    <h2 class="m-0 me-auto text-lg font-semibold">{snapshot?.sheetName}</h2>
    {#if !readonly}
      <Button size="sm" variant="outlined" icon={faPen} onClick={() => void edit()}>{$t("gradebook.sheetUse.editSheet")}</Button>
      {#if !graded}<Button size="sm" variant="outlined" icon={faRightLeft} onClick={() => void openPicker()}>{$t("gradebook.sheetUse.otherSheet")}</Button>{/if}
    {/if}
  </div>
  {#if !readonly}<p class="m-0 text-sm text-muted">{graded ? $t("gradebook.sheetUse.sheetGraded") : $t("gradebook.sheetUse.sheetFollows")}</p>{/if}
  {#if error}<Alert severity="danger">{error}</Alert>{/if}
  {#if edited}
    <Alert severity="warning" title={$t("gradebook.sheetUse.sheetChanged")}>
      <p class="m-0">{tooMany ? $t("gradebook.sheetUse.gradesChanged") : $t("gradebook.sheetUse.sheetChangedText")}</p>
      {#snippet actions()}
        {#if !tooMany}<Button size="sm" loading={busy} onClick={() => (confirm = true)}>{$t("gradebook.sheetUse.takeOver")}</Button>{/if}
        <Button size="sm" variant="text" onClick={() => (edited = null)}>{$t("gradebook.sheetUse.keep")}</Button>
      {/snippet}
    </Alert>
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

  {#if snapshot}
    {#if snapshot.content.intro}<p class="m-0 text-sm whitespace-pre-line">{snapshot.content.intro}</p>{/if}
    {#each items as item (item.id)}
      {@const grade = item.rubric ? gradeOf(item.rubric.content, item.rubric.gradeId) : undefined}
      {#if grade && item.rubric}
        <section class="flex flex-col gap-3">
          {#if items.length > 1}<h3 class="m-0 border-b border-line pb-1 text-base font-semibold">{grade.title}</h3>{/if}
          {#each grade.sections as section, si (section.id)}
            <RubricSectionTable {section} mode={item.rubric.content.mode} levels={levelsOf(item.rubric.content)} first={si === 0} last={si === grade.sections.length - 1} removable={false} readonly onChange={() => {}} onMove={() => {}} onRemove={() => {}} newRow={() => section.rows[0]} />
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
  open={confirm}
  title={$t("gradebook.sheetUse.takeOver")}
  message={$t("gradebook.sheetUse.takeOverMessage")}
  confirmText={$t("gradebook.sheetUse.takeOver")}
  cancelText={$t("common.cancel")}
  {busy}
  onConfirm={() => edited && void apply(edited)}
  onCancel={() => (confirm = false)}
/>
