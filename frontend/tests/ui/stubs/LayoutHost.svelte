<script lang="ts">
  // Test host for a route layout: renders it around a MountCounter page.
  import type { Component, Snippet } from "svelte";
  import MountCounter from "./MountCounter.svelte";

  let { layout: Layout }: { layout: Component<{ children?: Snippet }> } = $props();
</script>

<Layout><MountCounter /></Layout>
