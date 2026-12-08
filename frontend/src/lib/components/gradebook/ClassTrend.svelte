<script lang="ts">
  /** The class's development above the gradebook (docs/dev/gradebook.md "Visualisation"): the class mean per counting item of the scope over time, with the range from the best to the worst mark. Folds away. */
  import { t } from "#lib/i18n";
  import { CollapsibleSection } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import { classSeries, termStarts } from "#lib/gradebook/insights";
  import { formatGrade } from "#lib/gradebook/scales";
  import GradeLineChart from "./GradeLineChart.svelte";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    /** The active students. */
    ids: readonly string[];
    valueOf: ValueOf;
    scope: string;
  }

  let { scheme, items, ids, valueOf, scope }: Props = $props();

  let open = $state(true);
  let points = $derived(classSeries(scheme, items, ids, valueOf, scope));
  let rows = $derived(points.map((p) => ({ label: p.item.title ?? "", value: p.mean, min: p.min, max: p.max })));
  let boundaries = $derived(
    scope === "year" ? termStarts(scheme, points.map((p) => p.item)).map((s) => ({ at: s.at, label: scheme.terms.find((x) => x.id === s.termId)?.name ?? "" })) : []
  );
  const formatValue = (v: number) => (scheme.scale === "grades" ? formatGrade(v) : String(Math.round(v * 100) / 100));
</script>

{#if rows.length > 1}
  <div class="mb-4">
    <CollapsibleSection title={$t("gradebook.classTrend.title")} {open} onToggle={(next) => (open = next)}>
      <div class="max-w-wide">
        <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.classTrend.legend")}</p>
        <GradeLineChart {rows} scale={scheme.scale} {boundaries} format={formatValue} ariaLabel={$t("gradebook.classTrend.chartLabel", { values: rows.map((r) => `${r.label} ${formatValue(r.value)}`).join(", ") })} />
      </div>
    </CollapsibleSection>
  </div>
{/if}
