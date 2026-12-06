<script lang="ts">
  /** New grade in one tap (issue #375): pick what is graded; title (the type), date, term, category, scale and weight take defaults, and the class list opens. "More settings" opens the full item dialog instead. */
  import { faComments, faEllipsis, faFlask, faPersonChalkboard, faQuestion, faUsersGear, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Icon, Modal, TextInput, actionIcons } from "#lib/components/ui";
  import { today } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeItemType, GradingScheme } from "#lib/db/schema";
  import { newGradeItem } from "#lib/gradebook/gradebookData";
  import { ITEM_TYPES, termOf, termRange } from "#lib/gradebook/schemes";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** The item to grade now (not stored until its first grade). */
    onCreate: (item: GradeItemRecord) => void;
    /** "Oral" collects participation notes: the item (with its range) is stored at once and the participation page opens. */
    onParticipation: (item: GradeItemRecord) => void;
    onMore: () => void;
    /** "Import from list…": grades from a pasted list or file. */
    onImport: () => void;
    onClose: () => void;
  }

  let { courseId, scheme, onCreate, onParticipation, onMore, onImport, onClose }: Props = $props();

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

  /** The term of today as the period; the date is its start, so the item sorts and counts in that term. */
  function createParticipation() {
    const range = termRange(today(), scheme.terms);
    const item = newGradeItem(courseId, "oral", translate("gradebook.types.oral"), scheme, range.from);
    onParticipation({ ...item, termId: termOf(range.from, scheme.terms), participation: range });
  }

  function pick(type: GradeItemType) {
    if (type === "other") askingName = true;
    else if (type === "oral") createParticipation();
    else create(type);
  }
</script>

<Modal open title={$t("gradebook.newGrade.title")} size="medium" {onClose}>
  <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.newGrade.hint")}</p>
  <div class="grid grid-cols-2 gap-2 @md:grid-cols-3">
    {#each ITEM_TYPES as type (type)}
      <button
        type="button"
        class="{tile} {askingName && type === 'other' ? 'border-primary' : ''}"
        onclick={() => pick(type)}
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
