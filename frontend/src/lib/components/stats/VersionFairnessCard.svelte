<script lang="ts">
  // Average % per exam version and per position (issues #339, #348); styled like the analytics page's VariantFairnessTable.
  import { Badge, Card, EmptyState, TableScroller } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import type { VersionFairness } from "#lib/analytics/versionFairness";

  interface Props {
    fairness: VersionFairness;
    class?: string;
  }

  let { fairness, class: className = "" }: Props = $props();

  let comparable = $derived(fairness.versions.filter((v) => v.avgPercent !== null).length >= 2);
  const pct = (v: number) => $fmt.percent(v / 100, 0);
  const points = (v: number) => $fmt.number(v, { maximumFractionDigits: 0 });
  const gapText = (gap: number, flagged: boolean) => $t(flagged ? "versions.results.gapFlagged" : "versions.results.gapBalanced", { delta: points(gap) });
</script>


<Card class="mb-6 {className}">
  <div class="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
    <div class="min-w-0 flex-1 basis-64">
      <h3 class="m-0 text-lg font-semibold text-content">{$t("versions.results.fairnessTitle")}</h3>
      <p class="m-0 mt-1 text-sm text-muted">{$t("versions.results.fairnessDescription")}</p>
    </div>
    {#if fairness.gap !== null}<Badge severity={fairness.flagged ? "warning" : "success"} size="xs">{gapText(fairness.gap, fairness.flagged)}</Badge>{/if}
  </div>

  {#if !comparable}
    <EmptyState title={$t("versions.results.empty")} />
  {:else}
    <TableScroller>
      <table class="data-table data-table-compact">
        <thead>
          <tr>
            <th>{$t("versions.results.colPosition")}</th>
            {#each fairness.versions as v (v.version.id)}
              <th>{$t("versions.badge", { label: v.version.label })}</th>
            {/each}
            <th>{$t("versions.results.colGap")}</th>
          </tr>
        </thead>
        <tbody>
          <tr class={fairness.flagged ? "bg-warning/10" : ""}>
            <td><strong>{$t("versions.results.overall")}</strong></td>
            {#each fairness.versions as v (v.version.id)}
              <td>
                {#if v.avgPercent !== null}
                  <strong>{pct(v.avgPercent)}</strong>
                  <span class="ml-1 text-xs text-muted">{$t("versions.results.graded", { count: v.count })}</span>
                {:else}
                  <span class="text-muted">{$t("stats.shared.notGraded")}</span>
                {/if}
              </td>
            {/each}
            <td>{#if fairness.gap !== null}<Badge severity={fairness.flagged ? "warning" : "success"} size="xs">{gapText(fairness.gap, fairness.flagged)}</Badge>{/if}</td>
          </tr>
          {#each fairness.positions as row (row.position)}
            <tr class={row.flagged ? "bg-warning/10" : ""}>
              <td>{row.position}</td>
              {#each row.perVersion as value, i (fairness.versions[i].version.id)}
                <td>
                  {#if value !== null}
                    {pct(value)}
                  {:else}
                    <span class="text-muted">–</span>
                  {/if}
                </td>
              {/each}
              <td>{#if row.gap !== null}<Badge severity={row.flagged ? "warning" : "success"} size="xs">{gapText(row.gap, row.flagged)}</Badge>{/if}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </TableScroller>
  {/if}
</Card>
