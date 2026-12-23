<script lang="ts">
  /** The gradebook settings of an item with its own page: each column of a presentation or project (issue #387) or a collected grade (issue #443) through the one item form (`GradeItemDialog inline`), the page's own settings in `children`, and deleting the whole thing. */
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { Button, ConfirmDialog, Field, Select, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { checkPageDelete, deleteItemPage } from "#lib/gradebook/deleteGradeItems";
  import { DeleteQuestion } from "#lib/gradebook/deleteQuestion.svelte";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import GradeItemDialog from "./GradeItemDialog.svelte";

  interface Props {
    courseTitle: string;
    scheme: GradingScheme;
    /** The course's first school year (`courseStartYear`). */
    startYear?: number | null;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    entries: readonly GradeEntryRecord[];
    keyOf: () => CryptoKey | null;
    onSaved: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;
    onDeleted: () => void;
    /** The delete button and its question; default: a criterion sheet's use. */
    deleteText?: string;
    deleteMessage?: string;
    /** Settings of the page's own, between the item form and the delete. */
    children?: Snippet;
  }

  let { courseTitle, scheme, startYear = null, items, members, entries, keyOf, onSaved, onDeleted, deleteText, deleteMessage, children }: Props = $props();
  let deleteLabel = $derived(deleteText ?? $t("gradebook.sheetUse.delete"));

  let chosenId = $state("");
  let item = $derived(items.find((i) => i.id === chosenId) ?? items[0]);
  const deletion = new DeleteQuestion(() => checkPageDelete(items));
  const remove = () =>
    deletion.confirm(async (waiting) => {
      await deleteItemPage(items, courseTitle, waiting);
      onDeleted();
    });
</script>

<div class="flex max-w-form flex-col gap-4">
  {#if items.length > 1}
    <Field label={$t("gradebook.sheetUse.column")} compact>
      {#snippet children({ id })}
        <Select {id} value={item?.id ?? ""} onchange={(e: Event) => (chosenId = (e.currentTarget as HTMLSelectElement).value)}>
          {#each items as i (i.id)}<option value={i.id}>{i.title}</option>{/each}
        </Select>
      {/snippet}
    </Field>
  {/if}
  {#if item}
    {#key item.id}
      <GradeItemDialog inline courseId={item.courseId} {courseTitle} {scheme} {startYear} {item} {members} key={keyOf()} {entries} {onSaved} />
    {/key}
  {/if}
  {@render children?.()}
  <section class="mt-4 border-t border-line pt-4">
    <Button variant="outlined" severity="danger" icon={actionIcons.delete} disabled={deletion.busy} onClick={deletion.ask}>{deleteLabel}</Button>
    {#if deletion.error && !deletion.open}<p class="mt-2 mb-0 text-sm text-danger-fg" role="alert">{deletion.error}</p>{/if}
  </section>
</div>

<ConfirmDialog
  open={deletion.open}
  title={deleteLabel}
  message={deleteMessage ?? `${$t("gradebook.sheetUse.deleteMessage", { count: items.length, days: TRASH_DAYS })} ${deletion.waitingText}`.trim()}
  confirmText={deleteLabel}
  cancelText={$t("common.cancel")}
  severity="danger"
  busy={deletion.busy}
  error={deletion.error}
  onConfirm={remove}
  onCancel={deletion.cancel}
/>
