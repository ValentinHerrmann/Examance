<script lang="ts">
  /** The headline average's content (table cell and card head): the average, the trend arrow of the latest three marks against the earlier ones and, beneath, the distance to the class. */
  import { t } from "#lib/i18n";
  import { faArrowRight, faArrowTrendDown, faArrowTrendUp } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import { better, trendOf } from "#lib/gradebook/insights";
  import { formatAverage } from "#lib/gradebook/scales";

  interface Props {
    scheme: GradingScheme;
    value: number | null;
    classHeadline: number | null;
    /** The student's counting marks of the year in time order, for the trend. */
    values: readonly number[];
    formatValue: (v: number) => string;
    /** Show the distance to the class beneath; off in the collapsed year, which shows only the average. */
    distance?: boolean;
  }

  let { scheme, value, classHeadline, values, formatValue, distance = true }: Props = $props();

  const TREND = {
    up: { icon: faArrowTrendUp, class: "text-success-fg", key: "gradebook.table.trendUp" },
    down: { icon: faArrowTrendDown, class: "text-danger-fg", key: "gradebook.table.trendDown" },
    flat: { icon: faArrowRight, class: "text-muted", key: "gradebook.table.trendFlat" },
  } as const;

  let trend = $derived(trendOf(values, scheme.scale));
  let delta = $derived(value === null || classHeadline === null ? null : value - classHeadline);
  /** Signed with a real minus; a near-zero gap is "±0.00" and stays grey. */
  function signOf(d: number): string {
    if (Math.abs(d) < 0.005) return "±";
    return d > 0 ? "+" : "−";
  }
  let deltaText = $derived(delta === null ? "" : signOf(delta) + formatAverage(Math.abs(delta)));
  let deltaClass = $derived.by(() => {
    if (delta === null || Math.abs(delta) < 0.005) return "text-muted";
    return value !== null && classHeadline !== null && better(value, classHeadline, scheme.scale) ? "text-success-fg" : "text-danger-fg";
  });
</script>

{#if value !== null}
  <span class="inline-flex items-center gap-1">
    {formatAverage(value)}
    {#if trend}
      {@const look = TREND[trend.direction]}
      {@const tip = $t(look.key) + " – " + $t("gradebook.table.trendDetail", { recent: formatValue(trend.recent), before: formatValue(trend.before) })}
      <span class="text-xs {look.class}" title={tip}><Icon icon={look.icon} label={tip} /></span>
    {/if}
  </span>
  {#if distance && delta !== null}
    {@const tip = $t("gradebook.table.delta", { value: formatAverage(classHeadline ?? 0) })}
    <span class="block text-xs leading-tight font-normal {deltaClass}" title={tip} aria-label={`${deltaText}, ${tip}`}>{deltaText}</span>
  {/if}
{/if}
