<script lang="ts">
  import type { Snippet } from "svelte";

  const tones: Record<string, string> = {
    default: "",
    danger: "border border-danger/40",
    warning: "border border-warning/40",
  };

  /** The one card: `raised` (no border, soft shadow) or `bordered` (Artemis `p-panel`: thin border, header bar). Optional title row. */
  interface Props {
    variant?: "raised" | "bordered";
    /** False drops the body padding (tables, lists that run edge to edge). */
    padded?: boolean;
    /** Border colour of a raised card. */
    tone?: "default" | "danger" | "warning";
    title?: string | undefined;
    class?: string;
    actions?: Snippet;
    children?: Snippet;
  }

  let {
    variant = "raised",
    padded = true,
    tone = "default",
    title = undefined,
    class: className = "",
    actions,
    children,
  }: Props = $props();
</script>

{#if variant === "bordered"}
  <section class="min-w-0 rounded-md border border-line bg-surface-raised {className}">
    {#if title || actions}
      <header
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3"
      >
        {#if title}<h3 class="m-0 min-w-0 text-base font-semibold text-content">{title}</h3>{/if}
        {#if actions}
          <div class="flex flex-wrap items-center gap-2">{@render actions?.()}</div>
        {/if}
      </header>
    {/if}
    <div class={padded ? "p-4" : ""}>{@render children?.()}</div>
  </section>
{:else}
  <section
    class="min-w-0 rounded-xl bg-surface-raised shadow-sm {tones[tone]} {padded ? 'p-3 xl:p-5' : ''} {className}"
  >
    {#if title || actions}
      <header class="mb-2 xl:mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {#if title}<h2 class="m-0 min-w-0 text-lg font-semibold text-content">{title}</h2>{/if}
        {#if actions}
          <div class="flex flex-wrap items-center gap-2">{@render actions?.()}</div>
        {/if}
      </header>
    {/if}
    {@render children?.()}
  </section>
{/if}
