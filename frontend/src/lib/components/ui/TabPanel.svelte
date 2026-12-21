<script lang="ts">
  import type { Snippet } from "svelte";
  import { tabDomId } from "./Tabs.svelte";

  /** The content area of a `Tabs` strip given the same `panelId`: names the selected tab as its label. */
  interface Props {
    id: string;
    /** The selected tab's id (the strip's `value`). */
    value: string;
    class?: string;
    children: Snippet;
  }

  let { id, value, class: className = "", children }: Props = $props();
</script>

<div {id} role="tabpanel" aria-labelledby={tabDomId(id, value)} class={className}>
  {@render children()}
</div>
