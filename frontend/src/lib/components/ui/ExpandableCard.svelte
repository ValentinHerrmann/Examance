<script lang="ts">
  import type { Snippet } from "svelte";
  import { faChevronDown, faChevronUp } from "@fortawesome/free-solid-svg-icons";
  import Icon from "./Icon.svelte";
  import Checkbox from "./Checkbox.svelte";
  import BadgeScope from "./BadgeScope.svelte";
  import { planTitleRow, textLines, textWidth } from "#lib/utils/titleRowLayout";

  /** Collapsible list card (Artemis group card): row 1 holds the title, `preview` (only while collapsed) and `actions`, row 2 the `badges` (sized `auto` through `BadgeScope`). The title is the real toggle button; a click elsewhere on the header toggles too. Clicks/keys inside `actions` never toggle the card. `footer` is the dashed action row under `body`. */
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
    /** A row of a grouped list (`CollapsibleSection grouped`): no box of its own, tighter padding. */
    row?: boolean;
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
    row = false,
  }: Props = $props();

  const uid = $props.id();
  const bodyId = `expandable-card-${uid}`;
  let showPreview = $derived(!expanded && !!preview);
  let rowTone = $derived(selected ? "bg-highlight" : "hover:bg-surface-sunken");
  let closedCorners = $derived(expanded ? "" : "rounded-b-xl");

  let rowEl = $state<HTMLElement>();
  let titleEl = $state<HTMLElement>();
  let pillsEl = $state<HTMLElement>();
  let actionsEl = $state<HTMLElement>();
  // Stacked until measured, so a title is never squeezed on first paint.
  let stacked = $state(true);
  let pillWidth = $state(0);

  function measure(text: string) {
    if (!rowEl || !titleEl || !pillsEl) return;
    const gap = Number.parseFloat(getComputedStyle(rowEl).columnGap) || 0;
    const pillGap = Number.parseFloat(getComputedStyle(pillsEl).columnGap) || 0;
    const style = getComputedStyle(titleEl);
    // Built from the longhands: some engines serialise the computed `font` shorthand as "".
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const sideGap = Number.parseFloat(getComputedStyle(pillsEl.parentElement ?? pillsEl).columnGap) || 0;
    const plan = planTitleRow({
      rowWidth: rowEl.clientWidth,
      sideWidth: actionsEl ? actionsEl.offsetWidth + sideGap : 0,
      gap,
      pillGap,
      pillWidths: [...pillsEl.children].map((el) => (el as HTMLElement).offsetWidth),
      titleWidth: textWidth(text, font),
      titleLines: (width) => textLines(text, font, width),
    });
    stacked = plan.stacked;
    pillWidth = plan.stacked ? 0 : plan.pillWidth;
  }

  $effect(() => {
    const text = title;
    if (!showPreview || !rowEl || !pillsEl) return;
    let frame = 0;
    const schedule = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        measure(text);
      });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(rowEl);
    observer.observe(pillsEl);
    if (actionsEl) observer.observe(actionsEl);
    // The pill box has a fixed width side by side, so a changed pill of the same height resizes nothing.
    const mutations = new MutationObserver(schedule);
    mutations.observe(pillsEl, { childList: true, subtree: true, characterData: true });
    measure(text);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
    };
  });
</script>

<div class={row ? "" : "rounded-xl border border-line bg-surface-raised"}>
  <div
    class="flex cursor-pointer items-start gap-2 px-3 transition-colors xl:gap-3 xl:px-4 {row ? `py-2 xl:py-2.5 ${rowTone}` : `rounded-t-xl py-3 hover:bg-highlight xl:py-4 ${closedCorners}`}"
    role="presentation"
    onclick={onToggle}
  >
    {#if onSelect}
      <span class="mt-0.5 shrink-0" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
        <Checkbox checked={selected} onChange={onSelect} aria-label={title} />
      </span>
    {/if}
    <div class="flex min-w-0 flex-1 flex-col {row ? 'gap-0.5' : 'gap-2'}">
      <!-- Row 1: the title, then the preview pills and actions; both get their own rows when sharing one would squeeze the title (utils/titleRowLayout). -->
      <div bind:this={rowEl} class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-1">
        <h3 class="m-0 min-w-0 text-base font-semibold wrap-anywhere text-content {row ? '' : 'xl:text-lg'} {showPreview && stacked ? 'basis-full' : 'flex-1'}">
          <button
            bind:this={titleEl}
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
        {#if showPreview || actions}
          <!-- Centred in a box as tall as the title's first line (24px, 28px from xl), so pill and star (taller on touch) share its centre; baseline alignment would pick its last line. -->
          <div class="flex min-h-6 min-w-0 items-center gap-x-2 xl:min-h-7 {row ? '-my-1 pointer-coarse:-my-2' : ''} {showPreview && stacked ? 'basis-full' : 'shrink-0'}">
            {#if showPreview}
              <div
                bind:this={pillsEl}
                class="flex min-w-0 flex-wrap justify-end gap-1.5 *:max-w-full *:truncate *:whitespace-nowrap {stacked ? 'flex-1' : ''}"
                style:width={stacked ? undefined : `${pillWidth}px`}
              >
                {@render preview?.()}
              </div>
            {/if}
            {#if actions}
              <span bind:this={actionsEl} class="flex shrink-0 items-center gap-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
                {@render actions?.()}
              </span>
            {/if}
          </div>
        {/if}
      </div>
      {#if badges}
        <div class="flex flex-wrap items-center gap-1.5 empty:hidden"><BadgeScope size="auto">{@render badges()}</BadgeScope></div>
      {/if}
    </div>
    <span class="shrink-0 px-1 py-0.5 {expanded ? 'text-accent' : 'text-muted'}" aria-hidden="true">
      <Icon icon={expanded ? faChevronUp : faChevronDown} />
    </span>
  </div>

  {#if expanded}
    <div id={bodyId} class="{row ? '' : 'rounded-b-xl'} border-t border-line bg-surface-sunken/30 px-3 pb-3 pt-2 xl:px-5 xl:pb-5 xl:pt-4">
      {@render body?.()}
      {#if footer}
        <div class="mt-3 flex flex-wrap justify-end gap-2 border-t border-dashed border-line pt-3">
          {@render footer?.()}
        </div>
      {/if}
    </div>
  {/if}
</div>
