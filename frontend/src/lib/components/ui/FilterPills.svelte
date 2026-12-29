<script lang="ts">
  /** Filter pill row (Artemis): one "All" pill plus one per option with its count; wraps in a drawer, stacks in the desktop sidebar (`layout="responsive"`) or always wraps (`"wrap"`, for a header row). `onSelect` receives "ALL" or an option value. */
  interface Props {
    selected: string;
    allLabel: string;
    options?: { value: string; label: string; count: number }[];
    onSelect: (value: string) => void;
    layout?: "responsive" | "wrap";
  }

  let {
    selected,
    allLabel,
    options = [],
    onSelect,
    layout = "responsive",
  }: Props = $props();

  // In the filter column the choices are plain rows with the count on the right; wrapped rows stay pills.
  const rowBase = "flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border-0 px-3 py-1.5 text-left text-sm pointer-coarse:min-h-11 ";
  const pillBase =
    "box-border min-h-9 cursor-pointer rounded-xl border border-line bg-surface-raised px-3 py-1.5 text-left text-sm text-content hover:border-line-strong";
  const pillActive =
    "box-border min-h-9 cursor-pointer rounded-xl border border-accent bg-primary px-3 py-1.5 text-left text-sm font-semibold text-primary-contrast";
</script>

{#if layout === "responsive"}
  <div class="flex w-full flex-col gap-0.5">
    {#each [{ value: "ALL", label: allLabel, count: undefined }, ...options] as option (option.value)}
      <button type="button" class="{rowBase} {selected === option.value ? 'bg-highlight-strong font-semibold text-on-highlight' : 'bg-transparent text-content hover:bg-surface-inset'}" aria-label={option.count === undefined ? undefined : `${option.label} (${option.count})`} aria-pressed={selected === option.value} onclick={() => onSelect(option.value)}>
        <span class="min-w-0 wrap-anywhere">{option.label}</span>{#if option.count !== undefined}<span class="shrink-0 tabular-nums">{option.count}</span>{/if}
      </button>
    {/each}
  </div>
{:else}
<div class="flex w-full flex-row flex-wrap gap-1.5">
  <button type="button" class={selected === "ALL" ? pillActive : pillBase} aria-pressed={selected === "ALL"} onclick={() => onSelect("ALL")}>
    {allLabel}
  </button>
  {#each options as option (option.value)}
    <button
      type="button"
      class={selected === option.value ? pillActive : pillBase}
      aria-pressed={selected === option.value}
      onclick={() => onSelect(option.value)}
    >
      {option.label} ({option.count})
    </button>
  {/each}
</div>
{/if}
