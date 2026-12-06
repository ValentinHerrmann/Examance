<script lang="ts">
  /** New grade in one tap (issue #375): pick what is graded; title (the type), date, term, category, scale and weight take defaults, and the class list opens. A presentation or project goes on to a second step (issue #387): a criterion sheet (or a new one, or none), then optional groups. "More settings" opens the full item dialog instead. */
  import { faComments, faEllipsis, faFlask, faPersonChalkboard, faPlus, faQuestion, faUsersGear, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, Icon, Modal, OptionTile, Spinner, TextInput, actionIcons } from "#lib/components/ui";
  import RubricEditor from "#lib/components/rubrics/RubricEditor.svelte";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeItemType, GradeTeam, GradingScheme } from "#lib/db/schema";
  import { newGradeItem, newRubricItems } from "#lib/gradebook/gradebookData";
  import { createCriterionSheet, listCriterionSheets, type CriterionSheet } from "#lib/api/criterionSheets";
  import { countsRow, emptyRubric, rowsOf } from "#lib/gradebook/rubrics";
  import { ITEM_TYPES } from "#lib/gradebook/schemes";
  import TeamEditor from "./TeamEditor.svelte";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** The course's active students, for the groups step. */
    members: readonly CourseMember[];
    /** The item to grade now (not stored until its first grade). */
    onCreate: (item: GradeItemRecord) => void;
    /** The items of one use of a criterion sheet, one per grade of the sheet, with the chosen groups. */
    onCreateRubric: (items: GradeItemRecord[]) => void;
    onMore: () => void;
    /** "Import from list…": grades from a pasted list or file. */
    onImport: () => void;
    onClose: () => void;
  }

  let { courseId, scheme, members, onCreate, onCreateRubric, onMore, onImport, onClose }: Props = $props();

  /** Types that may start from a criterion sheet. */
  const SHEET_TYPES: readonly GradeItemType[] = ["presentation", "project"];
  /** The tile value of "without a sheet". */
  const NONE = "";

  let step = $state<"type" | "sheet" | "groups">("type");
  let sheetFor = $state<GradeItemType | null>(null);
  let sheets = $state.raw<CriterionSheet[] | null>(null);
  let sheetsError = $state("");
  let chosen = $state(NONE);
  let editing = $state.raw<CriterionSheet | null>(null);
  let creating = $state(false);
  let teams = $state.raw<GradeTeam[]>([]);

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
    const type = $t(`gradebook.types.${sheetFor}`);
    return step === "sheet" ? $t("gradebook.newGrade.sheetTitle", { type }) : $t("gradebook.newGrade.groupsTitle", { type });
  });

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const criteriaCount = (sheet: CriterionSheet) => sheet.content.grades.flatMap((g) => rowsOf(g)).filter(countsRow).length;

  function create(type: GradeItemType, name = translate(`gradebook.types.${type}`)) {
    onCreate(newGradeItem(courseId, type, name, scheme, today()));
  }

  function pick(type: GradeItemType) {
    if (type === "other") {
      askingName = true;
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
    if (chosenSheet) step = "groups";
    else create(sheetFor);
  }

  function start() {
    if (sheetFor && chosenSheet) onCreateRubric(newRubricItems(courseId, sheetFor, chosenSheet, scheme, today(), teams));
  }
</script>

{#snippet stepFooter()}
  <Button variant="outlined" severity="secondary" class="me-auto" onClick={() => (step = step === "groups" ? "sheet" : "type")}>{$t("gradebook.newGrade.back")}</Button>
  {#if step === "sheet"}
    <Button disabled={!sheets && !sheetsError} onClick={sheetNext}>{chosenSheet ? $t("gradebook.newGrade.next") : $t("gradebook.newGrade.startPlain")}</Button>
  {:else}
    <Button onClick={start}>{$t("gradebook.newGrade.startGrading")}</Button>
  {/if}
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
    {:else if step === "sheet"}
      <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.rubric.sheetHint")}</p>
      {#if sheetsError}
        <Alert severity="danger" class="mb-3" title={$t("gradebook.rubric.sheetsFailed")}>
          <p class="m-0">{sheetsError}</p>
          {#snippet actions()}<Button size="sm" variant="outlined" onClick={() => void loadSheets()}>{$t("common.retry")}</Button>{/snippet}
        </Alert>
      {/if}
      {#if !sheets && !sheetsError}
        <div class="flex justify-center py-4"><Spinner /></div>
      {:else}
        <div class="grid grid-cols-1 gap-2 @md:grid-cols-2" role="radiogroup" aria-label={$t("gradebook.rubric.sheet")}>
          {#each sheets ?? [] as sheet (sheet.id)}
            <OptionTile compact name="sheet" value={sheet.id} checked={chosen === sheet.id} title={sheet.name} text={$t("gradebook.rubric.sheetMeta", { mode: sheet.content.mode === "points" ? $t("rubrics.modePoints") : $t("rubrics.modeGrades"), count: criteriaCount(sheet) })} onToggle={() => (chosen = sheet.id)} />
          {/each}
          <OptionTile compact name="sheet" value={NONE} checked={!chosenSheet} title={$t("gradebook.rubric.withoutSheet")} text={$t("gradebook.rubric.withoutSheetText")} onToggle={() => (chosen = NONE)} />
        </div>
        {#if sheets?.length === 0}<p class="mt-3 mb-0 text-sm text-muted">{$t("gradebook.rubric.noSheets")}</p>{/if}
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outlined" icon={faPlus} loading={creating} disabled={creating} onClick={() => void newSheet()}>{$t("gradebook.rubric.newSheet")}</Button>
          <a href="/rubrics" class="text-sm text-accent">{$t("gradebook.rubric.manage")}</a>
        </div>
      {/if}
    {:else}
      <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.teams.stepHint")}</p>
      <TeamEditor {teams} {members} exportName={chosenSheet?.name} onChange={(next) => (teams = next)} />
    {/if}
  </Modal>
{/if}
