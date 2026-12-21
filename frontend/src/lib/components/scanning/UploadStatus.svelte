<script lang="ts">
  import type { Snippet } from "svelte";
  import { ProgressBar } from "#lib/components/ui";

  interface Props {
    isProcessing?: boolean;
    progress?: number;
    statusText?: string;
    /** Extra content above the progress, e.g. the hardware profile. */
    children?: Snippet;
  }

  let { isProcessing = false, progress = 0, statusText = "", children }: Props = $props();
</script>

{@render children?.()}

{#if isProcessing}
  <div class="mt-3">
    <ProgressBar label={statusText || undefined} value={progress} />
    <p class="mt-2 text-sm text-muted">{statusText}</p>
  </div>
{:else if statusText}
  <p class="mt-2 mb-0 text-sm text-muted">{statusText}</p>
{/if}
