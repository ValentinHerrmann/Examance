<script lang="ts">
  import type { Snippet } from "svelte";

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
    <div
      class="h-3 overflow-hidden rounded-md bg-surface-inset"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={Math.round(progress)}
    >
      <div class="h-full bg-primary transition-[width] duration-200" style="width: {progress}%"></div>
    </div>
    <p class="mt-2 text-sm text-muted">{statusText}</p>
  </div>
{:else if statusText}
  <p class="mt-2 mb-0 text-sm text-muted">{statusText}</p>
{/if}
