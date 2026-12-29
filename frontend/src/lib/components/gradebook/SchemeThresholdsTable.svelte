<script lang="ts">
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, TableScroller, TextInput } from "#lib/components/ui";
  import type { GradingScheme, ParticipationThreshold } from "#lib/db/schema";
  import { inScaleRange } from "#lib/gradebook/scales";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { focusRow } from "#lib/utils/rowFocus";

  /** The point steps of the participation suggestion (`SchemeDialog`, points mode). */
  interface Props {
    draft: GradingScheme;
    /** The allowed values, said when a step grade leaves the scale (#467). */
    rangeText: string;
  }

  let { draft = $bindable(), rangeText }: Props = $props();

  let root: HTMLElement | undefined = $state();
  let thresholds = $derived(draft.participation?.thresholds ?? []);
  let outOfRange = $derived(thresholds.some((th) => !inScaleRange(th.value, draft.scale)));

  /** Steps stay ordered by points (numeric compare), so the list reads like the table it is. */
  function setThresholds(next: ParticipationThreshold[]) {
    draft.participation = { ...draft.participation, calc: "points", thresholds: [...next].sort((a, b) => a.minPoints - b.minPoints) };
  }

  /** A typed step cell commits on change; text that is no number goes back to the stored one. */
  function setThreshold(i: number, field: keyof ParticipationThreshold, input: HTMLInputElement) {
    const n = parseDecimal(input.value);
    if (n === null) {
      input.value = String(thresholds[i][field]);
      return;
    }
    setThresholds(thresholds.map((th, j) => (j === i ? { ...th, [field]: n } : th)));
  }

  function add() {
    const step = { minPoints: 0, value: draft.scale === "grades" ? 3 : 8 };
    // The new step is sorted in, so its row is not the last one.
    const index = thresholds.filter((th) => th.minPoints <= step.minPoints).length;
    setThresholds([...thresholds, step]);
    void focusRow(root, index);
  }

  function remove(i: number) {
    setThresholds(thresholds.filter((_, j) => j !== i));
    void focusRow(root, i);
  }
</script>

<div bind:this={root}>
  <h4 class="mt-4 mb-1 text-sm font-semibold">{$t("gradebook.scheme.thresholdsTitle")}</h4>
  <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.thresholdsHint")}</p>
  <TableScroller label={$t("gradebook.scheme.thresholdsTitle")}>
    <table class="data-table data-table-compact w-full max-w-xs table-fixed">
      <thead>
        <tr>
          <th class="whitespace-normal">{$t("gradebook.scheme.thresholdMin")}</th>
          <th>{$t("gradebook.scheme.thresholdValue")}</th>
          <th class="w-12 pointer-coarse:w-15"><span class="sr-only">{$t("gradebook.scheme.rowActions")}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each thresholds as th, i (i)}
          <tr>
            <td><TextInput value={String(th.minPoints)} size="sm" inputmode="decimal" aria-label={$t("gradebook.scheme.thresholdMin")} onchange={(e: Event) => setThreshold(i, "minPoints", e.currentTarget as HTMLInputElement)} /></td>
            <td><TextInput value={String(th.value)} size="sm" inputmode="decimal" invalid={!inScaleRange(th.value, draft.scale)} aria-label={$t("gradebook.scheme.thresholdValue")} onchange={(e: Event) => setThreshold(i, "value", e.currentTarget as HTMLInputElement)} /></td>
            <td class="px-0.5">
              <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={$t("gradebook.scheme.removeThreshold", { name: String(th.minPoints) })} onClick={() => remove(i)} />
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </TableScroller>
  {#if outOfRange}<p class="mt-2 mb-0 text-sm text-danger-fg" role="alert">{rangeText}</p>{/if}
  <Button size="sm" variant="text" icon={faPlus} class="mt-2" data-add-row onClick={add}>{$t("gradebook.scheme.addThreshold")}</Button>
</div>
