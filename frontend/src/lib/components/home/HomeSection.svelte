<script lang="ts">
  /** One block of the home page: a heading, its links on the right, and the content. */
  import type { Snippet } from "svelte";

  let { title, actions, children }: { title: string; actions?: Snippet; children: Snippet } = $props();
</script>

<section class="flex min-w-0 flex-col gap-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 class="m-0 text-lg font-semibold text-content">{title}</h2>
    {#if actions}<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>{/if}
  </div>
  {@render children()}
</section>
