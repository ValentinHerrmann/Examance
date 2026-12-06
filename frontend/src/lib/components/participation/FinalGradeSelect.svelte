<script lang="ts">
  /** A student's final participation grade on the period item (issue #389): a dropdown of the scale's grades, "take over" the suggestion first (stored with `takenFrom`), a "changed" mark when a taken-over grade's suggestion has moved on. */
  import { t } from "#lib/i18n";
  import { Badge, Select } from "#lib/components/ui";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { Mark } from "#lib/gradebook/scales";
  import type { Suggestion } from "#lib/participation/notes";
  import { gradeOptions, markKey, withStored } from "#lib/participation/finalGrade";
  import { formatSuggestion, isChanged, takeOverValue } from "#lib/participation/suggestions";

  interface Props {
    scheme: GradingScheme;
    item: GradeItemRecord;
    entry?: GradeEntryRecord;
    suggestion?: Suggestion | null;
    label: string;
    disabled?: boolean;
    /** An empty mark removes the grade. */
    onPick: (mark: Mark) => void;
  }

  let { scheme, item, entry = undefined, suggestion = null, label, disabled = false, onPick }: Props = $props();

  const TAKE = "take";

  let options = $derived(withStored(gradeOptions(item, scheme), entry));
  let from = $derived(suggestion?.value ?? null);
  let target = $derived(from === null ? null : takeOverValue(from, item, scheme));
  let changed = $derived(isChanged(entry, suggestion ?? undefined));

  function choose(key: string) {
    if (key === TAKE) {
      if (target !== null && from !== null) onPick({ value: target, takenFrom: from });
      return;
    }
    const option = options.find((o) => o.key === key);
    onPick(option ? { ...option.mark } : {});
  }
</script>

<span class="flex shrink-0 items-center gap-1">
  {#if changed}<Badge severity="warning" size="xs" title={$t("gradebook.takeOver.changedTitle", { value: formatSuggestion(entry?.takenFrom ?? 0, scheme) })}>{$t("gradebook.takeOver.changed")}</Badge>{/if}
  <span class="w-20 shrink-0"><Select size="sm" aria-label={$t("participation.final.label", { name: label })} {disabled} value={markKey(entry ?? {})} onchange={(e) => choose(e.currentTarget.value)}>
    <option value="">{$t("participation.final.none")}</option>
    {#if target !== null && from !== null}<option value={TAKE}>{$t("participation.final.take", { value: formatSuggestion(from, scheme) })}</option>{/if}
    {#each options as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
  </Select></span>
</span>
