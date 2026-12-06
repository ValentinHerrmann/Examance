<script lang="ts">
  /** New grade in one tap (issue #375): pick what is graded; title (the type), date, term, category, scale and weight take defaults, and the class list opens. A presentation or project may start from a criterion sheet (issue #387). "More settings" opens the full item dialog instead. */
  import { faComments, faEllipsis, faFlask, faPersonChalkboard, faQuestion, faUsersGear, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Icon, Modal, TextInput, actionIcons } from "#lib/components/ui";
  import { today } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeItemType, GradingScheme } from "#lib/db/schema";
  import { newGradeItem, newRubricItems } from "#lib/gradebook/gradebookData";
  import { listCriterionSheets, type CriterionSheet } from "#lib/api/criterionSheets";
  import { ITEM_TYPES } from "#lib/gradebook/schemes";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** The item to grade now (not stored until its first grade). */
    onCreate: (item: GradeItemRecord) => void;
    /** The items of one use of a criterion sheet, one per grade of the sheet. */
    onCreateRubric: (items: GradeItemRecord[]) => void;
    onMore: () => void;
    /** "Import from list…": grades from a pasted list or file. */
    onImport: () => void;
    onClose: () => void;
  }

  let { courseId, scheme, onCreate, onCreateRubric, onMore, onImport, onClose }: Props = $props();

  /** Types that may start from a criterion sheet. */
  const SHEET_TYPES: readonly GradeItemType[] = ["presentation", "project"];
  let sheetFor = $state<GradeItemType | null>(null);
  let sheets = $state.raw<CriterionSheet[] | null>(null);
  let sheetsError = $state("");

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

  function create(type: GradeItemType, name = translate(`gradebook.types.${type}`)) {
    onCreate(newGradeItem(courseId, type, name, scheme, today()));
  }

  async function pick(type: GradeItemType) {
    if (type === "other") {
      askingName = true;
      return;
    }
    if (!SHEET_TYPES.includes(type)) {
      create(type);
      return;
    }
    sheetFor = type;
    if (sheets) return;
    try {
      sheets = await listCriterionSheets();
      // Without sheets there is nothing to choose: start right away.
      if (sheets.length === 0) create(type);
    } catch (err) {
      sheetsError = err instanceof Error ? err.message : String(err);
    }
  }

  function createWith(sheet: CriterionSheet) {
    if (sheetFor) onCreateRubric(newRubricItems(courseId, sheetFor, sheet, scheme, today()));
  }
</script>

<Modal open title={$t("gradebook.newGrade.title")} size="medium" {onClose}>
  <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.newGrade.hint")}</p>
  <div class="grid grid-cols-2 gap-2 @md:grid-cols-3">
    {#each ITEM_TYPES as type (type)}
      <button
        type="button"
        class="{tile} {(askingName && type === 'other') || sheetFor === type ? 'border-primary' : ''}"
        onclick={() => void pick(type)}
      >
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
  {#if sheetFor && (sheets?.length || sheetsError)}
    {@const type = sheetFor}
    <section class="mt-3 rounded-md border border-line p-3" aria-label={$t("gradebook.rubric.withSheet")}>
      <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.rubric.sheetHint")}</p>
      {#if sheetsError}<p class="mt-0 mb-2 text-sm text-danger-fg" role="alert">{$t("gradebook.rubric.sheetsFailed")}</p>{/if}
      <div class="flex flex-wrap gap-2">
        {#each sheets ?? [] as sheet (sheet.id)}
          <Button variant="outlined" onClick={() => createWith(sheet)}>{sheet.name}</Button>
        {/each}
        <Button variant="text" onClick={() => create(type)}>{$t("gradebook.rubric.withoutSheet")}</Button>
      </div>
      <a href="/rubrics" class="mt-2 inline-block text-sm text-accent">{$t("gradebook.rubric.manage")}</a>
    </section>
  {/if}
  {#if askingName}
    <form class="mt-3 flex items-end gap-2" onsubmit={(e) => { e.preventDefault(); if (otherName.trim()) create("other", otherName.trim()); }}>
      <TextInput bind:value={otherName} class="min-w-0 flex-1" placeholder={$t("gradebook.newGrade.otherName")} aria-label={$t("gradebook.newGrade.otherName")} autofocus />
      <Button type="submit" disabled={!otherName.trim()}>{$t("gradebook.newGrade.start")}</Button>
    </form>
  {/if}
  <div class="mt-4 flex justify-end">
    <Button variant="text" onClick={onMore}>{$t("gradebook.newGrade.more")}</Button>
  </div>
</Modal>
