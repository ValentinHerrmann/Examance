<script lang="ts">
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { Icon } from "#lib/components/ui";
  import { faSort, faSortDown, faSortUp } from "@fortawesome/free-solid-svg-icons";

  /** Column header that sorts its table; `direction` is null while another column (or none) sorts. With `children` the header keeps its own content and the sort is an icon button beside it; with `inner` the whole header is the sort button showing `inner` (named by `label`), `after` sits beside it, and `quietIdle` hides the idle arrow. */
  interface Props {
    label: string;
    direction: "asc" | "desc" | null;
    onToggle: () => void;
    class?: string;
    rowspan?: number;
    children?: Snippet;
    inner?: Snippet;
    after?: Snippet;
    quietIdle?: boolean;
  }

  let { label, direction, onToggle, class: className = "", rowspan = undefined, children = undefined, inner = undefined, after = undefined, quietIdle = false }: Props = $props();

  const ARIA = { asc: "ascending", desc: "descending" } as const;
  const ICON = { asc: faSortUp, desc: faSortDown } as const;
  let title = $derived($t("common.sort.label") + ": " + label);
</script>

<th scope="col" class={className} {rowspan} aria-sort={direction ? ARIA[direction] : "none"}>
  {#if children}
    <div class="flex items-start justify-center gap-0.5">
      <div class="min-w-0">{@render children()}</div>
      <button type="button" class="inline-flex min-h-6 cursor-pointer items-center border-0 bg-transparent p-0.5 text-inherit hover:text-accent pointer-coarse:min-h-11" {title} aria-label={title} onclick={onToggle}>
        <Icon icon={direction ? ICON[direction] : faSort} class={direction ? "text-accent" : "text-subtle"} />
      </button>
    </div>
  {:else}
    <button
      type="button"
      class="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 font-[inherit] text-inherit hover:text-accent"
      {title}
      aria-label={inner ? title : undefined}
      onclick={onToggle}
    >
      {#if inner}{@render inner()}{:else}{label}{/if}
      {#if direction || !quietIdle}<Icon icon={direction ? ICON[direction] : faSort} class={direction ? "text-accent" : "text-subtle"} />{/if}
    </button>{#if after}{@render after()}{/if}
  {/if}
</th>
