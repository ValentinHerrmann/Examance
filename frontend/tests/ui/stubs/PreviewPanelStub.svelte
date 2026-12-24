<script lang="ts">
  /** Stands in for ExamPreviewPanel: only the refresh every compile starts with. */
  let { refreshSources, exercises, loaded }: { refreshSources: () => Promise<void>; exercises: { name: string }[]; loaded: boolean } = $props();
</script>

<button onclick={refreshSources}>compile</button>
{#if loaded}<output>{exercises.map((e) => e.name).join(",")}</output>{/if}
