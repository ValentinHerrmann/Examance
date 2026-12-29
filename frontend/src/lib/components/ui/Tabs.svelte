<script lang="ts" module>
  /** DOM id of the tab *id* in a strip whose panel is *panelId*; `TabPanel` names its tab with it. */
  export function tabDomId(panelId: string, id: string): string {
    return `${panelId}-tab-${id}`;
  }
</script>

<script lang="ts">
  import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import Icon from "./Icon.svelte";

  type Item = { id: string; label: string; href?: string; icon?: IconDefinition; count?: number };

  /** Tab strip. Items are buttons; an item with `href` renders a link (route-driven tabs) and `value` marks the selected one. */
  interface Props {
    items: Item[];
    value?: string | undefined;
    label?: string | undefined;
    onChange?: ((id: string) => void) | undefined;
    /** Id of the `TabPanel` showing the selected tab's content: links tab and panel for screen readers. */
    panelId?: string;
    /** Below `sm`, show only icons (and counts); labels stay for screen readers. Every item needs an icon. */
    compact?: boolean;
    /** One rounded track with the selected segment raised, for a few views of the same page. */
    segmented?: boolean;
    class?: string;
  }

  let {
    items,
    value = items[0]?.id,
    label = undefined,
    onChange = undefined,
    panelId = undefined,
    compact = false,
    segmented = false,
    class: className = "",
  }: Props = $props();

  let list: HTMLElement | undefined = $state();

  /** Brings the selected tab into the strip's visible part; only the strip scrolls, never the page (`scrollIntoView` would). */
  function showSelected() {
    const tab = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!list || !tab) return;
    const strip = list.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left < strip.left || box.width > strip.width) list.scrollLeft += box.left - strip.left;
    else if (box.right > strip.right) list.scrollLeft += box.right - strip.right;
  }

  $effect(() => {
    if (value && items.length) showSelected();
  });

  // Turning a tablet or a button appearing beside the strip can cover the tab again.
  $effect(() => {
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(showSelected);
    observer.observe(list);
    return () => observer.disconnect();
  });

  function select(id: string) {
    value = id;
    onChange?.(id);
  }

  function onKeydown(event: KeyboardEvent) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const tabs = Array.from(list?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    const current = tabs.findIndex((el) => el === document.activeElement);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else next = tabs.length - 1;
    tabs[next]?.focus();
    // Button tabs activate on focus move; link tabs wait for Enter.
    if (!items[next]?.href) select(items[next].id);
  }

  let base = $derived(
    segmented
      ? "inline-flex min-h-8 flex-auto shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border-0 px-1.5 py-1 text-xs font-semibold whitespace-nowrap no-underline sm:flex-none sm:text-sm sm:px-4 pointer-coarse:min-h-11"
      : "inline-flex shrink-0 cursor-pointer items-center gap-2 border-0 bg-transparent px-4 py-3 text-base font-semibold whitespace-nowrap no-underline pointer-coarse:min-h-11",
  );
  let active = $derived(segmented ? "bg-surface-raised text-content shadow-sm" : "-mb-px border-b-2 border-primary text-accent");
</script>

<div
  bind:this={list}
  role="tablist"
  aria-label={label}
  tabindex="-1"
  class="scroll-pane flex overflow-x-auto overflow-y-hidden {segmented ? 'max-w-full gap-0.5 rounded-xl bg-surface-track p-0.5 sm:w-fit' : 'border-b border-line'} {className}"
  onkeydown={onKeydown}
>
  {#each items as item (item.id)}
    {@const selected = item.id === value}
    {@const state = selected
      ? active
      : "bg-transparent text-muted hover:text-content"}
    {#if item.href}
      <a
        href={item.href}
        role="tab"
        id={panelId ? tabDomId(panelId, item.id) : undefined}
        aria-selected={selected ? "true" : "false"}
        aria-controls={panelId && selected ? panelId : undefined}
        tabindex={selected ? 0 : -1}
        class="{base} {state} {compact ? 'flex-1 justify-center sm:flex-none' : ''}"
        onclick={() => select(item.id)}
      >
        {#if item.icon}<span class={segmented ? "hidden sm:inline" : ""}><Icon icon={item.icon} /></span>{/if}<span class={compact ? "sr-only sm:not-sr-only" : ""}>{item.label}</span>{#if item.count !== undefined}<span
            class="rounded-md bg-surface-inset px-1.5 text-sm font-normal text-muted">{item.count}</span
          >{/if}
      </a>
    {:else}
      <button
        type="button"
        role="tab"
        id={panelId ? tabDomId(panelId, item.id) : undefined}
        aria-selected={selected ? "true" : "false"}
        aria-controls={panelId && selected ? panelId : undefined}
        tabindex={selected ? 0 : -1}
        class="{base} {state} {compact ? 'flex-1 justify-center sm:flex-none' : ''}"
        onclick={() => select(item.id)}
      >
        {#if item.icon}<span class={segmented ? "hidden sm:inline" : ""}><Icon icon={item.icon} /></span>{/if}<span class={compact ? "sr-only sm:not-sr-only" : ""}>{item.label}</span>{#if item.count !== undefined}<span
            class="rounded-md bg-surface-inset px-1.5 text-sm font-normal text-muted">{item.count}</span
          >{/if}
      </button>
    {/if}
  {/each}
</div>
