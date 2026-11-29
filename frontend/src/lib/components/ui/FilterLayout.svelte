<script lang="ts">
  import type { Snippet } from "svelte";
  import { faAnglesLeft, faAnglesRight, faFilter } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { minWidth } from "#lib/stores/viewport";
  import { filterPreference, setFilterCollapsed } from "#lib/stores/shell";
  import FilterDrawer from "./FilterDrawer.svelte";
  import Badge from "./Badge.svelte";
  import Icon from "./Icon.svelte";
  import Tooltip from "./Tooltip.svelte";

  /** Overview-page layout: filters left from `lg` (sticky, collapsible to a 64px rail; open by default from `xl`), in a drawer below it, list on the right. The `filters` snippet renders in both places; its `close` closes the drawer (no-op in the sidebar). */
  interface Props {
    title: string;
    toggleLabel: string;
    activeCount?: number;
    /** A refresh is running: the list stays, dimmed and marked busy. */
    busy?: boolean;
    filters?: Snippet<[{ close: () => void }]>;
    children?: Snippet;
  }

  let {
    title,
    toggleLabel,
    activeCount = 0,
    busy = false,
    filters,
    children,
  }: Props = $props();

  let open = $state(false);

  const isXl = minWidth("xl", true);
  let collapsed = $derived($filterPreference === "collapsed" || ($filterPreference === null && !$isXl));

  const toggleClass =
    "flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-sm text-muted hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11";
</script>

<FilterDrawer bind:open {title} {toggleLabel} {activeCount}>
  {@render filters?.({ close: () => (open = false) })}
</FilterDrawer>

<div
  class="grid min-w-0 grid-cols-1 items-start gap-4 xl:gap-6 {collapsed
    ? 'lg:grid-cols-[4rem_minmax(0,1fr)]'
    : 'lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]'}"
>
  <div class="sticky top-2 hidden max-h-[calc(100dvh-1rem)] min-w-0 overflow-y-auto lg:block">
    {#if collapsed}
      <Tooltip text={$t("common.filters.expand")} placement="right" wrapperClass="flex w-full">
        <button
          type="button"
          class="{toggleClass} flex-col justify-center gap-1 py-2"
          aria-expanded={false}
          aria-label={$t("common.filters.expand")}
          onclick={() => setFilterCollapsed(false)}
        >
          <Icon icon={faFilter} />
          {#if activeCount > 0}<Badge severity="primary" size="xs">{activeCount}</Badge>{/if}
          <Icon icon={faAnglesRight} />
        </button>
      </Tooltip>
    {:else}
      <button
        type="button"
        class="{toggleClass} mb-2"
        aria-expanded={true}
        aria-label={$t("common.filters.collapse")}
        title={$t("common.filters.collapse")}
        onclick={() => setFilterCollapsed(true)}
      >
        <Icon icon={faAnglesLeft} />
        <span class="truncate">{$t("common.filters.collapse")}</span>
      </button>
      {@render filters?.({ close: () => {} })}
    {/if}
  </div>
  <div class="min-w-0 transition-opacity {busy ? 'opacity-60' : ''}" aria-busy={busy}>
    {@render children?.()}
  </div>
</div>
