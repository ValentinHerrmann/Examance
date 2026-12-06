<script lang="ts">
  /** New grade in one tap (issue #375): pick what is graded; title (the type), date, term, category, scale and weight take defaults, and the class list opens. A presentation or project goes on to a second step (issue #387): a criterion sheet (or a new one, or none); with a sheet its own page opens on the plan. "More settings" opens the full item dialog instead. */
  import { faComments, faEllipsis, faFlask, faPersonChalkboard, faQuestion, faUsersGear, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Icon, Modal, TextInput, actionIcons } from "#lib/components/ui";
  import RubricEditor from "#lib/components/rubrics/RubricEditor.svelte";
  import SheetPicker from "#lib/components/rubrics/SheetPicker.svelte";
  import { today } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeItemType, GradingScheme } from "#lib/db/schema";
  import { newGradeItem, newRubricItems } from "#lib/gradebook/gradebookData";
  import { createCriterionSheet, listCriterionSheets, type CriterionSheet } from "#lib/api/criterionSheets";
  import { emptyRubric } from "#lib/gradebook/rubrics";
  import { ITEM_TYPES, termOf, termRange } from "#lib/gradebook/schemes";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** The item to grade now (not stored until its first grade). */
    onCreate: (item: GradeItemRecord) => void;
    /** "Oral" collects participation notes: the item (with its range) is stored at once and the participation page opens. */
    onParticipation: (item: GradeItemRecord) => void;
    /** The items of one use of a criterion sheet, one per grade of the sheet; its page opens on the plan. */
    onCreateRubric: (items: GradeItemRecord[]) => void;
    onMore: () => void;
    /** "Import from list…": grades from a pasted list or file. */
    onImport: () => void;
    onClose: () => void;
  }

  let { courseId, scheme, onCreate, onCreateRubric, onParticipation, onMore, onImport, onClose }: Props = $props();

  /** Types that may start from a criterion sheet. */
  const SHEET_TYPES: readonly GradeItemType[] = ["presentation", "project"];
  /** The tile value of "without a sheet". */
  const NONE = "";

  let step = $state<"type" | "sheet">("type");
  let sheetFor = $state<GradeItemType | null>(null);
  let sheets = $state.raw<CriterionSheet[] | null>(null);
  let sheetsError = $state("");
  let chosen = $state(NONE);
  let editing = $state.raw<CriterionSheet | null>(null);
  let creating = $state(false);

  const ICONS: Record<string, IconDefinition> = {
    oral: faComments,
    presentation: faPersonChalkboard,
    project: faUsersGear,
    abfrage: faQuestion,
    practical: faFlask,
    other: faEllipsis,
  };

  const tile = "flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-line bg-surface-raised p-2 text-center text-sm font-semibold text-content hover:bg-surface-inset";
  let otherName = $state("");
  let askingName = $state(false);
  let chosenSheet = $derived(sheets?.find((s) => s.id === chosen));
  let modalTitle = $derived.by(() => {
    if (step === "type" || !sheetFor) return $t("gradebook.newGrade.title");
    return $t("gradebook.newGrade.sheetTitle", { type: $t(`gradebook.types.${sheetFor}`) });
  });

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

  function create(type: GradeItemType, name = translate(`gradebook.types.${type}`)) {
    onCreate(newGradeItem(courseId, type, name, scheme, today()));
  }

  /** The term of today as the period; the date is its start, so the item sorts and counts in that term. */
  function createParticipation() {
    const range = termRange(today(), scheme.terms);
    const item = newGradeItem(courseId, "oral", translate("gradebook.types.oral"), scheme, range.from);
    onParticipation({ ...item, termId: termOf(range.from, scheme.terms), participation: range });
  }

  function pick(type: GradeItemType) {
    if (type === "other") {
      askingName = true;
      return;
    }
    if (type === "oral") {
      createParticipation();
      return;
    }
    if (!SHEET_TYPES.includes(type)) {
      create(type);
      return;
    }
    sheetFor = type;
    step = "sheet";
    if (!sheets) void loadSheets();
  }

  async function loadSheets(select?: string) {
    sheetsError = "";
    try {
      sheets = await listCriterionSheets();
      chosen = select ?? (sheets.some((s) => s.id === chosen) ? chosen : (sheets[0]?.id ?? NONE));
    } catch (err) {
      sheetsError = errorText(err);
    }
  }

  /** A new, empty sheet opens in the editor; closing it comes back here with the sheet chosen. */
  async function newSheet() {
    creating = true;
    sheetsError = "";
    try {
      const content = emptyRubric("points", { grade: $t("rubrics.defaults.grade"), section: $t("rubrics.defaults.section"), row: $t("rubrics.defaults.row") });
      editing = await createCriterionSheet($t("rubrics.defaults.name"), content);
    } catch (err) {
      sheetsError = errorText(err);
    } finally {
      creating = false;
    }
  }

  function edited(sheet: CriterionSheet) {
    sheets = [...(sheets ?? []).filter((s) => s.id !== sheet.id), sheet];
    chosen = sheet.id;
  }

  /** The editor saved every change through `edited`; a sheet left untouched still joins the list. */
  function closeEditor() {
    const sheet = editing;
    editing = null;
    if (!sheet) return;
    if (sheets?.some((s) => s.id === sheet.id)) chosen = sheet.id;
    else edited(sheet);
  }

  function sheetNext() {
    if (!sheetFor) return;
    if (chosenSheet) onCreateRubric(newRubricItems(courseId, sheetFor, chosenSheet, scheme, today()));
    else create(sheetFor);
  }
</script>

{#snippet stepFooter()}
  <Button variant="outlined" severity="secondary" class="me-auto" onClick={() => (step = "type")}>{$t("gradebook.newGrade.back")}</Button>
  <Button disabled={!sheets && !sheetsError} onClick={sheetNext}>{chosenSheet ? $t("gradebook.newGrade.toPlan") : $t("gradebook.newGrade.startPlain")}</Button>
{/snippet}

{#if editing}
  <RubricEditor sheet={editing} onSaved={edited} onClose={closeEditor} />
{:else}
  <Modal open title={modalTitle} size="medium" {onClose} footer={step === "type" ? undefined : stepFooter}>
    {#if step === "type"}
      <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.newGrade.hint")}</p>
      <div class="grid grid-cols-2 gap-2 @md:grid-cols-3">
        {#each ITEM_TYPES as type (type)}
          <button type="button" class="{tile} {askingName && type === 'other' ? 'border-primary' : ''}" onclick={() => pick(type)}>
            <Icon icon={ICONS[type]} class="text-lg text-accent" />
            {$t(`gradebook.types.${type}`)}
          </button>
        {/each}
        <button type="button" class="{tile} border-dashed" onclick={onImport}>
          <Icon icon={actionIcons.import} class="text-lg text-accent" />
          {$t("gradebook.import.fromList")}
        </button>
      </div>
      <p class="mt-3 mb-0 text-sm text-muted">{$t("gradebook.newGrade.examsHint")} <a href="/exams" class="link">{$t("gradebook.newGrade.toExams")}</a></p>
      {#if askingName}
        <form class="mt-3 flex items-end gap-2" onsubmit={(e) => { e.preventDefault(); if (otherName.trim()) create("other", otherName.trim()); }}>
          <TextInput bind:value={otherName} class="min-w-0 flex-1" placeholder={$t("gradebook.newGrade.otherName")} aria-label={$t("gradebook.newGrade.otherName")} autofocus />
          <Button type="submit" disabled={!otherName.trim()}>{$t("gradebook.newGrade.start")}</Button>
        </form>
      {/if}
      <div class="mt-4 flex justify-end">
        <Button variant="text" onClick={onMore}>{$t("gradebook.newGrade.more")}</Button>
      </div>
    {:else}
      <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.rubric.sheetHint")}</p>
      <SheetPicker {sheets} error={sheetsError} {chosen} withNone {creating} onChoose={(id) => (chosen = id)} onNew={() => void newSheet()} onRetry={() => void loadSheets()} />
    {/if}
  </Modal>
{/if}
