<script lang="ts">
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Radio, TableScroller, TextInput } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import { newCategoryId } from "#lib/gradebook/schemes";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { focusRow as focusIn } from "#lib/utils/rowFocus";

  /** The categories of a grading structure (`SchemeDialog`); removing is the dialog's, which may ask first. */
  interface Props {
    draft: GradingScheme;
    onRemove: (id: string, name: string) => void;
  }

  let { draft = $bindable(), onRemove }: Props = $props();

  let root: HTMLElement | undefined = $state();
  export const focusRow = (index: number) => focusIn(root, index);

  function add() {
    draft.categories = [...draft.categories, { id: newCategoryId(), name: "", weight: 1 }];
    draft.templateId = "custom";
    void focusRow(draft.categories.length - 1);
  }

  function setExamDefault(id: string) {
    draft.categories = draft.categories.map((c) => ({ ...c, examDefault: c.id === id }));
    draft.templateId = "custom";
  }
</script>

<section bind:this={root}>
  <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.categories")}</h3>
  <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.categoriesHint")}</p>
  <TableScroller label={$t("gradebook.scheme.categories")}>
    <table class="data-table data-table-compact w-full max-w-2xl table-fixed">
      <thead>
        <tr>
          <th class="whitespace-normal">{$t("gradebook.scheme.categoryName")}</th>
          <th class="w-20">{$t("gradebook.scheme.weight")}</th>
          <th class="w-24">{$t("gradebook.scheme.examDefault")}</th>
          <th class="w-12 pointer-coarse:w-15"><span class="sr-only">{$t("gradebook.scheme.rowActions")}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each draft.categories as cat, i (cat.id)}
          {@const name = cat.name.trim() || $t("gradebook.scheme.row", { n: i + 1 })}
          <tr>
            <td><TextInput bind:value={cat.name} size="sm" aria-label={$t("gradebook.scheme.categoryName")} invalid={!cat.name.trim()} oninput={() => (draft.templateId = "custom")} /></td>
            <td>
              <TextInput
                value={String(cat.weight)}
                size="sm"
                inputmode="decimal"
                aria-label={$t("gradebook.scheme.weight")}
                invalid={cat.weight <= 0}
                oninput={(e: Event) => ((draft.categories[i].weight = parseDecimal((e.currentTarget as HTMLInputElement).value) ?? 0), (draft.templateId = "custom"))}
              />
            </td>
            <td>
              <Radio name="exam-category" value={cat.id} group={draft.categories.find((c) => c.examDefault)?.id} class="justify-center pointer-coarse:min-w-11" aria-label={`${$t("gradebook.scheme.examDefault")}: ${name}`} onchange={() => setExamDefault(cat.id)} />
            </td>
            <td class="px-0.5">
              <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={$t("gradebook.scheme.removeCategory", { name })} disabled={draft.categories.length < 2} onClick={() => onRemove(cat.id, cat.name)} />
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </TableScroller>
  <Button size="sm" variant="text" icon={faPlus} class="mt-2" data-add-row onClick={add}>{$t("gradebook.scheme.addCategory")}</Button>
</section>
