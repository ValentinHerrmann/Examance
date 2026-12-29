<script lang="ts">
  import type { Snippet } from "svelte";
  import { ProgressBar } from "#lib/components/ui";

  interface Props {
    isProcessing?: boolean;
    progress?: number;
    statusText?: string;
    /** Extra content beside the status text, e.g. the hardware profile. */
    children?: Snippet;
  }

  let { isProcessing = false, progress = 0, statusText = "", children }: Props = $props();
</script>

{#if isProcessing}
  <div class="mt-3"><ProgressBar label={statusText || undefined} value={progress} /></div>
{/if}
<div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
  {#if statusText}<p class="m-0">{statusText}</p>{/if}
  {@render children?.()}
</div>
