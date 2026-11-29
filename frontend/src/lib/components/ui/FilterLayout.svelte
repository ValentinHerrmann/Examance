<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { faAnglesLeft, faAnglesRight } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { minWidth } from "#lib/stores/viewport";
  import { filterPreference, setFilterCollapsed } from "#lib/stores/shell";
  import type { FilterSection, FilterSectionKey } from "#lib/utils/listFilter";
  import { createPeekTimer } from "#lib/utils/peekTimer";
  import { fillViewport } from "#lib/utils/fillViewport";
  import FilterDrawer from "./FilterDrawer.svelte";
  import Icon from "./Icon.svelte";
  import Tooltip from "./Tooltip.svelte";

  /** Overview-page layout: filters left from `lg` (sticky, collapsible to a 64px icon rail like `layout/ExamSidebar`; open by default from `xl`), in a drawer below it, list on the right. A rail icon opens the column only until a filter is committed (docs/dev/ui_shell.md). */
  interface Props {
    title: string;
    toggleLabel: string;
    activeCount?: number;
    /** One rail icon per section of the `filters` snippet (`filterSections()` in `utils/listFilter.ts`). */
    sections?: FilterSection[];
    /** A refresh is running: the list stays, dimmed and marked busy. */
    busy?: boolean;
    filters?: Snippet<[{ close: () => void }]>;
    children?: Snippet;
  }

  let {
    title,
    toggleLabel,
    activeCount = 0,
    sections = [],
    busy = false,
    filters,
    children,
  }: Props = $props();

  let open = $state(false);
  let column = $state<HTMLDivElement>();
  /** The rail icon that opened the column temporarily; null when not peeking. */
  let peek = $state<FilterSectionKey | null>(null);

  const isXl = minWidth("xl", true);
  let collapsed = $derived($filterPreference === "collapsed" || ($filterPreference === null && !$isXl));
  let shown = $derived(!collapsed || peek !== null);
  // The toggle names what it does to the stored state: while peeking it pins the column open.
  let toggleText = $derived(collapsed ? $t("common.filters.expand") : $t("common.filters.collapse"));

  async function fold() {
    const key = peek;
    const hadFocus = !!column?.contains(document.activeElement);
    timer.hold();
    peek = null;
    if (!hadFocus || !key) return;
    await tick();
    column?.querySelector<HTMLElement>(`[data-rail-key="${key}"]`)?.focus();
  }

  const timer = createPeekTimer(() => void fold());

  async function openSection(key: FilterSectionKey) {
    peek = key;
    await tick();
    const section = column?.querySelector<HTMLElement>(`[data-filter-section="${key}"]`);
    section?.scrollIntoView({ block: "nearest" });
    section?.querySelector<HTMLElement>("input, select, button")?.focus();
  }

  function toggle() {
    timer.hold();
    // Pinning a peeked column keeps it open for good.
    setFilterCollapsed(!collapsed && peek === null);
    peek = null;
  }

  function onCommit(event: Event) {
    if (peek === null) return;
    if (event.type === "change" || (event.target as Element).closest("[data-filter-commit] button")) timer.commit();
  }

  function onHold() {
    if (peek !== null) timer.hold();
  }

  function onKeydown(event: KeyboardEvent) {
    if (peek !== null && event.key === "Escape") void fold();
  }

  // While peeking, a press outside the column folds it; the timer never outlives the component.
  $effect(() => {
    if (peek === null) return;
    const outside = (event: PointerEvent) => {
      if (!column?.contains(event.target as Node)) void fold();
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  });
  $effect(() => () => timer.hold());

  const itemClass =
    "relative flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-sm text-muted hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11";
</script>

<FilterDrawer bind:open {title} {toggleLabel} {activeCount}>
  {@render filters?.({ close: () => (open = false) })}
</FilterDrawer>

<div
  class="grid min-w-0 grid-cols-1 items-start gap-4 xl:gap-6 {shown
    ? 'lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]'
    : 'lg:grid-cols-[4rem_minmax(0,1fr)]'}"
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={column}
    use:fillViewport={{ sticky: true }}
    class="sticky top-2 hidden min-w-0 flex-col lg:flex"
    onchange={onCommit}
    onclick={onCommit}
    onpointerdown={onHold}
    onfocusin={onHold}
    oninput={onHold}
    onkeydown={onKeydown}
  >
    <div class="scroll-pane min-h-0 flex-1 overflow-y-auto">
      {#if shown}
        {@render filters?.({ close: () => {} })}
      {:else}
        <ul class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label={title}>
          {#each sections as section (section.key)}
            {@const label = $t(section.labelKey)}
            <li>
              <Tooltip text={label} placement="right" wrapperClass="flex w-full">
                <button
                  type="button"
                  class="{itemClass} justify-center"
                  data-rail-key={section.key}
                  aria-label={section.active ? `${label} (${$t("common.filters.active")})` : label}
                  onclick={() => void openSection(section.key)}
                >
                  <Icon icon={section.icon} class="w-4 text-base" />
                  {#if section.active}<span class="absolute top-1.5 right-2.5 size-2 rounded-full bg-primary" aria-hidden="true"></span>{/if}
                </button>
              </Tooltip>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <div class="mt-2 shrink-0 border-t border-line pt-2">
      <button
        type="button"
        class="{itemClass} min-h-9 {shown ? '' : 'justify-center'}"
        aria-expanded={shown}
        aria-label={toggleText}
        title={toggleText}
        onclick={toggle}
      >
        <Icon icon={collapsed ? faAnglesRight : faAnglesLeft} />
        {#if shown}<span class="truncate">{toggleText}</span>{/if}
      </button>
    </div>
  </div>
  <div class="min-w-0 transition-opacity {busy ? 'opacity-60' : ''}" aria-busy={busy}>
    {@render children?.()}
  </div>
</div>
