<script lang="ts" module>
  export interface Stat {
    label: string;
    value: string;
    /** Smaller text right behind the value, e.g. "/40". */
    suffix?: string;
    /** A second line under the value. */
    note?: string;
    /** Explains the figure; the label itself opens it. */
    info?: string;
    /** CSS colour of the value, only where it stands for a grade. */
    color?: string;
    /** Marks a figure that needs a look. */
    attention?: boolean;
    /** Makes the value a link to what it counts. */
    href?: string;
  }
</script>

<script lang="ts">
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import type { HelpTopicId } from "#lib/help/topics";

  /** Key figures as one strip with dividers, never one card per number. Bare: the caller's `Card padded={false}` is the only box. */
  interface Props {
    items: Stat[];
    /** `rows` lists label and value on one line each, for a narrow column. */
    layout?: "columns" | "rows";
    /** Grid columns (container variants of the caller's `@container`). */
    columns?: string;
    /** Help topic the explanations link to. */
    topic?: HelpTopicId;
  }

  let { items, layout = "columns", columns = "grid-cols-2 @xl:grid-cols-4", topic = undefined }: Props = $props();

  let rows = $derived(layout === "rows");
</script>

<!-- In columns every cell draws its left and top line; the clip hides those at the strip's own edge, so any wrapping keeps clean dividers. -->
<dl class="m-0 {rows ? 'divide-y divide-line' : `grid overflow-hidden rounded-xl bg-stat-strip ${columns}`}">
  {#each items as item (item.label)}
    <div class={rows ? "flex min-w-0 items-baseline justify-between gap-4 py-2" : "-mt-px -ml-px flex min-w-0 flex-col gap-0.5 border-t border-l border-line px-4 py-3"}>
      <dt class="min-w-0 text-sm text-muted">
        {#if item.info}<InfoTip text={item.info} {topic} label={item.label} asText />{:else}{item.label}{/if}
      </dt>
      <dd
        class="m-0 font-semibold tabular-nums {rows ? 'shrink-0 text-lg' : 'text-xl'} {item.attention ? 'text-danger-fg' : 'text-content'}"
        style={item.color ? `color: color-mix(in oklab, ${item.color} var(--grade-share), var(--grade-ink))` : undefined}
      >
        {#if item.href}
          <a href={item.href} aria-label="{item.label}: {item.value}" class="inline-flex min-w-11 items-center text-inherit underline pointer-coarse:min-h-11">{item.value}</a>
        {:else}
          {item.value}
        {/if}{#if item.suffix}<span class="text-sm text-muted">{item.suffix}</span>{/if}
      </dd>
      {#if item.note}<dd class="m-0 text-xs text-muted">{item.note}</dd>{/if}
    </div>
  {/each}
</dl>
