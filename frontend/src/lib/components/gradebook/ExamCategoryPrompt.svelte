<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Asks once where newly linked exams count (issue #375): each exam with the category its testart suggests (the exam category only for a Schulaufgabe); saving stores the exam items, so they are not asked again. */
  import { untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, Select } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { itemCategory } from "#lib/gradebook/schemes";

  interface Props {
    /** Generated exam items that were never stored (the exam was linked since the last visit). */
    items: readonly GradeItemRecord[];
    scheme: GradingScheme;
    key: CryptoKey | null;
    onSaved: () => void;
    /** Later: asked again on the next visit. */
    onClose: () => void;
  }

  let { items, scheme, key, onSaved, onClose }: Props = $props();

  // Local edit buffer: item id → chosen category id.
  let chosen = $state<Record<string, string>>(untrack(() => Object.fromEntries(items.map((i) => [i.id, itemCategory(i, scheme) ?? ""]))));
  let busy = $state(false);
  let error = $state("");

  async function save() {
    busy = true;
    error = "";
    try {
      for (const item of items) await gradeItemRepository.save({ ...item, categoryId: chosen[item.id] || undefined }, key); // NOSONAR: one item at a time
      onSaved();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open title={$t("gradebook.examCategory.title")} size="small" {onClose} {error}>
  <p class="mt-0 mb-4 text-sm text-muted">{$t("gradebook.examCategory.hint")}</p>
  <div class="flex flex-col gap-3">
    {#each items as item (item.id)}
      <Field label={item.title}>
        {#snippet children({ id })}
          <Select {id} bind:value={chosen[item.id]}>
            {#each scheme.categories as cat (cat.id)}<option value={cat.id}>{cat.name}</option>{/each}
          </Select>
        {/snippet}
      </Field>
    {/each}
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("gradebook.examCategory.later")}</Button>
    <Button loading={busy} disabled={busy} onClick={save}>{$t("common.save")}</Button>
  {/snippet}
</Modal>
