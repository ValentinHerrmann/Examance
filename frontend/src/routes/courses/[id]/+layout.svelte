<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/state";

  let { children }: { children?: Snippet } = $props();

  let courseId = $derived(page.params.id || "");
</script>

<!-- Keyed: SvelteKit reuses pages across ids, so another course remounts them instead of keeping (and writing to) the old one's state (issue #464). -->
{#key courseId}{@render children?.()}{/key}
