<script lang="ts">
  /** The gradebook's class-average row: the mean of each column with a tiny distribution strip beneath (docs/dev/gradebook.md "Visualisation"). */
  import { t } from "#lib/i18n";
  import type { GradeCategory, GradeItemRecord, GradeTerm, GradingScheme } from "#lib/db/schema";
  import { itemAverage, type StudentAverages, type ValueOf } from "#lib/gradebook/averages";
  import { formatAverage } from "#lib/gradebook/scales";
  import GradeDistribution from "./GradeDistribution.svelte";

  interface Props {
    scheme: GradingScheme;
    columns: readonly { cat: GradeCategory; items: readonly GradeItemRecord[] }[];
    terms: readonly GradeTerm[];
    /** The active students' rows. */
    rows: readonly { avg: StudentAverages; terms: ReadonlyMap<string, number | null> }[];
    ids: readonly string[];
    valueOf: ValueOf;
    classOverall: number | null;
    hasFinal: boolean;
    formatValue: (v: number) => string;
  }

  let { scheme, columns, terms, rows, ids, valueOf, classOverall, hasFinal, formatValue }: Props = $props();

  const shown = (v: number | null, format: (v: number) => string) => (v === null ? "" : format(v));
  const meanOf = (values: (number | null)[]) => {
    const present = values.filter((v): v is number => v !== null);
    return present.length ? present.reduce((a, b) => a + b, 0) / present.length : null;
  };
</script>

<tfoot>
  <tr>
    <th scope="row" class="sticky start-0 z-1 bg-surface-raised align-middle text-start">{$t("gradebook.table.classAverage")}</th>
    {#each columns as col (col.cat.id)}
      {#each col.items as item (item.id)}
        <td class="text-center text-sm text-muted tabular-nums"><GradeDistribution scale={scheme.scale} values={ids.map((id) => valueOf(item.id, id))} mean={shown(itemAverage(item.id, ids, valueOf), formatValue)} /></td>
      {/each}
      {@const cats = rows.map((r) => r.avg.categories.get(col.cat.id) ?? null)}
      <td class="border-s-4 border-transparent text-center text-sm text-muted tabular-nums"><GradeDistribution scale={scheme.scale} values={cats} mean={shown(meanOf(cats), formatAverage)} /></td>
    {/each}
    {#each terms as term (term.id)}
      {@const values = rows.map((r) => r.terms.get(term.id) ?? null)}
      <td class="border-s-4 border-transparent text-center text-sm text-muted tabular-nums"><GradeDistribution scale={scheme.scale} {values} mean={shown(meanOf(values), formatAverage)} /></td>
    {/each}
    <td class="border-s-4 border-transparent text-center text-sm text-muted tabular-nums"><GradeDistribution scale={scheme.scale} values={rows.map((r) => r.avg.overall)} mean={shown(classOverall, formatAverage)} /></td>
    <td></td>
    {#if hasFinal}<td></td>{/if}
  </tr>
</tfoot>
