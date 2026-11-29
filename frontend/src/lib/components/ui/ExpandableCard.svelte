<script module lang="ts">
  let nextId = 0;
</script>

<script lang="ts">
  import { setContext, type Snippet } from "svelte";
  import { faChevronDown, faChevronUp } from "@fortawesome/free-solid-svg-icons";
  import Icon from "./Icon.svelte";
  import Checkbox from "./Checkbox.svelte";

  /** Collapsible list card (Artemis group card): row 1 holds the title, `preview` (only while collapsed) and `actions`, row 2 the `badges` (sized `auto` through context). The title is the real toggle button; a click elsewhere on the header toggles too. Clicks/keys inside `actions` never toggle the card. `footer` is the dashed action row under `body`. */
  interface Props {
    expanded?: boolean;
    title: string;
    onToggle: () => void;
    badges?: Snippet;
    actions?: Snippet;
    preview?: Snippet;
    body?: Snippet;
    footer?: Snippet;
    /** With `onSelect`, a list-selection checkbox sits before the title (issue #261); its clicks never toggle the card. */
    selected?: boolean;
    onSelect?: (on: boolean) => void;
  }

  let {
    expanded = false,
    title,
    onToggle,
    badges,
    actions,
    preview,
    body,
    footer,
    selected = false,
    onSelect,
  }: Props = $props();

  const bodyId = `expandable-card-${nextId++}`;
  setContext("badgeSize", "auto");
  let showPreview = $derived(!expanded && !!preview);
</script>

<div class="rounded-xl border border-line bg-surface-raised">
  <div
    class="flex cursor-pointer items-start gap-2 rounded-t-xl px-3 py-2 transition-colors hover:bg-highlight xl:gap-3 xl:px-4 xl:py-3 {expanded ? '' : 'rounded-b-xl'}"
    role="presentation"
    onclick={onToggle}
  >
    {#if onSelect}
      <span class="mt-0.5 shrink-0" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
        <Checkbox checked={selected} onChange={onSelect} aria-label={title} />
      </span>
    {/if}
    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
      <!-- Row 1: title, then preview and actions on the right; on phones the preview drops under the title. -->
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <h3 class="m-0 min-w-0 flex-1 text-base font-semibold wrap-anywhere text-content xl:text-lg">
          <button
            type="button"
            class="cursor-pointer rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onclick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >{title}</button>
        </h3>
        {#if showPreview}
          <div class="order-last flex min-w-0 basis-full flex-wrap gap-1.5 sm:order-none sm:basis-auto">
            {@render preview?.()}
          </div>
        {/if}
        {#if actions}
          <span class="flex items-center gap-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
            {@render actions?.()}
          </span>
        {/if}
      </div>
      {#if badges}
        <div class="flex flex-wrap items-center gap-1.5 empty:hidden">{@render badges()}</div>
      {/if}
    </div>
    <span class="shrink-0 px-1 py-0.5 {expanded ? 'text-accent' : 'text-muted'}" aria-hidden="true">
      <Icon icon={expanded ? faChevronUp : faChevronDown} />
    </span>
  </div>

  {#if expanded}
    <div id={bodyId} class="rounded-b-xl border-t border-line bg-surface-sunken/30 px-3 pb-3 pt-2 xl:px-5 xl:pb-5 xl:pt-4">
      {@render body?.()}
      {#if footer}
        <div class="mt-3 flex flex-wrap justify-end gap-2 border-t border-dashed border-line pt-3">
          {@render footer?.()}
        </div>
      {/if}
    </div>
  {/if}
</div>
