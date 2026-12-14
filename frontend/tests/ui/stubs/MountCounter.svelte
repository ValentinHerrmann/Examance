<script lang="ts">
  // Test stand-in for a page: counts its mounts in `globalThis.__mounts`.
  import { onMount } from "svelte";
  onMount(() => {
    const g = globalThis as { __mounts?: number };
    g.__mounts = (g.__mounts ?? 0) + 1;
  });
</script>
