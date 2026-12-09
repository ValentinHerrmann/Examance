<script lang="ts">
  /** The gradebook settings of a presentation or project (issue #387): each column of the sheet use through the one item form (`GradeItemDialog inline`), and deleting the whole use. */
  import { t } from "#lib/i18n";
  import { Button, ConfirmDialog, Field, Select, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { revokeSheetUse } from "#lib/sharing/sheetShare";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import GradeItemDialog from "#lib/components/gradebook/GradeItemDialog.svelte";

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
  }

  let { courseTitle, scheme, startYear = null, items, members, entries, keyOf, onSaved, onDeleted }: Props = $props();

  let chosenId = $state("");
  let item = $derived(items.find((i) => i.id === chosenId) ?? items[0]);
  let confirm = $state(false);
  let busy = $state(false);
  let error = $state("");

  async function remove() {
    busy = true;
    error = "";
    try {
      if (items[0]) {
        try {
          await revokeSheetUse(items[0]);
        } catch (err) {
          throw new Error(`${$t("sharing.errors.revoke")} ${err instanceof Error ? err.message : ""}`.trim(), { cause: err });
        }
      }
      const group = newTrashGroup();
      for (const i of items) await gradeItemRepository.delete(i.id, { group }, courseTitle); // NOSONAR: one column at a time, one trash group
      confirm = false;
      onDeleted();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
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
  <section class="mt-4 border-t border-line pt-4">
    <Button variant="outlined" severity="danger" icon={actionIcons.delete} onClick={() => (confirm = true)}>{$t("gradebook.sheetUse.delete")}</Button>
    {#if error}<p class="mt-2 mb-0 text-sm text-danger-fg" role="alert">{error}</p>{/if}
  </section>
</div>

<ConfirmDialog
  open={confirm}
  title={$t("gradebook.sheetUse.delete")}
  message={$t("gradebook.sheetUse.deleteMessage", { count: items.length, days: TRASH_DAYS })}
  confirmText={$t("gradebook.sheetUse.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={remove}
  onCancel={() => (confirm = false)}
/>
