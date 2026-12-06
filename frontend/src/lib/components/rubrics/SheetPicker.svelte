<script lang="ts">
  /** Picks a criterion sheet of the library as tiles (issue #387), with "New sheet" and a link to the library; used by New grade and a presentation's sheet tab. */
  import { faPlus } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, OptionTile, Spinner } from "#lib/components/ui";
  import type { CriterionSheet } from "#lib/api/criterionSheets";
  import { countsRow, rowsOf } from "#lib/gradebook/rubrics";

  interface Props {
    /** Null while loading. */
    sheets: readonly CriterionSheet[] | null;
    error?: string;
    /** The chosen sheet's id; "" is "without a sheet" when `withNone`. */
    chosen: string;
    onChoose: (id: string) => void;
    withNone?: boolean;
    creating?: boolean;
    onNew: () => void;
    onRetry: () => void;
  }

  let { sheets, error = "", chosen, onChoose, withNone = false, creating = false, onNew, onRetry }: Props = $props();

  const criteriaCount = (sheet: CriterionSheet) => sheet.content.grades.flatMap((g) => rowsOf(g)).filter(countsRow).length;
</script>

{#if error}
  <Alert severity="danger" class="mb-3" title={$t("gradebook.rubric.sheetsFailed")}>
    <p class="m-0">{error}</p>
    {#snippet actions()}<Button size="sm" variant="outlined" onClick={onRetry}>{$t("common.retry")}</Button>{/snippet}
  </Alert>
{/if}
{#if !sheets && !error}
  <div class="flex justify-center py-4"><Spinner /></div>
{:else}
  <div class="grid grid-cols-1 gap-2 @md:grid-cols-2 @3xl:grid-cols-3" role="radiogroup" aria-label={$t("gradebook.rubric.sheet")}>
    {#each sheets ?? [] as sheet (sheet.id)}
      <OptionTile compact name="sheet" value={sheet.id} checked={chosen === sheet.id} title={sheet.name} text={$t("gradebook.rubric.sheetMeta", { mode: sheet.content.mode === "points" ? $t("rubrics.modePoints") : $t("rubrics.modeGrades"), count: criteriaCount(sheet) })} onToggle={() => onChoose(sheet.id)} />
    {/each}
    {#if withNone}
      <OptionTile compact name="sheet" value="" checked={!sheets?.some((s) => s.id === chosen)} title={$t("gradebook.rubric.withoutSheet")} text={$t("gradebook.rubric.withoutSheetText")} onToggle={() => onChoose("")} />
    {/if}
  </div>
  {#if sheets?.length === 0}<p class="mt-3 mb-0 text-sm text-muted">{$t("gradebook.rubric.noSheets")}</p>{/if}
  <div class="mt-3 flex flex-wrap items-center gap-3">
    <Button size="sm" variant="outlined" icon={faPlus} loading={creating} disabled={creating} onClick={onNew}>{$t("gradebook.rubric.newSheet")}</Button>
    <a href="/rubrics" class="text-sm text-accent">{$t("gradebook.rubric.manage")}</a>
  </div>
{/if}
