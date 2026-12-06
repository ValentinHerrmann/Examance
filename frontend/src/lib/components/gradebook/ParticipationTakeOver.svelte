<script lang="ts">
  /** One student's participation suggestion beside their grade (issue #389): entry count, suggestion, a "changed" badge when a taken-over grade has moved on, and the take-over button. */
  import { t } from "#lib/i18n";
  import { Badge, Button } from "#lib/components/ui";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { Suggestion } from "#lib/participation/notes";
  import { formatSuggestion, isChanged, takeOverValue } from "#lib/participation/suggestions";

  interface Props {
    scheme: GradingScheme;
    item: GradeItemRecord;
    suggestion: Suggestion;
    entry?: GradeEntryRecord;
    /** The suggestion on the item's scale, with the value it is taken from. */
    onTake: (value: number, takenFrom: number) => void;
  }

  let { scheme, item, suggestion, entry = undefined, onTake }: Props = $props();

  let target = $derived(suggestion.value === null ? null : takeOverValue(suggestion.value, item, scheme));
  let changed = $derived(isChanged(entry, suggestion));

  function take() {
    if (target !== null && suggestion.value !== null) onTake(target, suggestion.value);
  }
</script>

<span class="flex flex-wrap items-center gap-2 text-sm">
  <Badge severity={suggestion.belowMin ? "warning" : "secondary"} title={suggestion.belowMin ? $t("gradebook.takeOver.tooFewTitle") : undefined}>
    {$t("gradebook.takeOver.count", { count: suggestion.count })}{suggestion.belowMin ? ` · ${$t("gradebook.takeOver.tooFew")}` : ""}
  </Badge>
  <span class="text-muted">{suggestion.value === null ? $t("gradebook.takeOver.none") : $t("gradebook.takeOver.suggestion", { value: formatSuggestion(suggestion.value, scheme) })}</span>
  {#if changed}
    <Badge severity="warning" title={$t("gradebook.takeOver.changedTitle", { value: formatSuggestion(entry?.takenFrom ?? 0, scheme) })}>{$t("gradebook.takeOver.changed")}</Badge>
  {/if}
  <Button size="sm" variant="outlined" disabled={target === null} onClick={take}>{$t("gradebook.takeOver.take")}</Button>
</span>
