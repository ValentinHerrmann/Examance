<script lang="ts">
  import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import { scrollToAnchor } from "#lib/utils/scrollToAnchor";

  interface Props {
    /** Anchor links to the sections of a long page (the in-app manual): sticky left column from `lg`, scrolling top strip below. */
    items: { id: string; label: string; icon?: IconDefinition }[];
    ariaLabel: string;
  }

  let { items, ariaLabel }: Props = $props();

  // Modified clicks keep the browser default.
  function jump(e: MouseEvent, id: string) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !scrollToAnchor(id)) return;
    e.preventDefault();
    history.replaceState(history.state, "", `#${id}`);
  }
</script>

<nav
  aria-label={ariaLabel}
  class="sticky top-0 z-10 -mx-3 mb-4 bg-surface-base px-3 py-2 lg:top-6 lg:z-auto lg:mx-0 lg:mb-0 lg:w-56 lg:shrink-0 lg:self-start lg:bg-transparent lg:p-0"
>
  <ul class="m-0 flex list-none gap-1 overflow-x-auto p-0 lg:flex-col lg:overflow-visible">
    {#each items as item (item.id)}
      <li class="shrink-0 lg:shrink">
        <a
          href="#{item.id}"
          onclick={(e) => jump(e, item.id)}
          class="flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap text-muted lg:pl-5 no-underline transition-colors hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11 lg:whitespace-normal"
        >
          {#if item.icon}<Icon icon={item.icon} />{/if}
          <span class="min-w-0">{item.label}</span>
        </a>
      </li>
    {/each}
  </ul>
</nav>
