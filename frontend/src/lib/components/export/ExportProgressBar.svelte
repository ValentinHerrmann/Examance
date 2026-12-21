<script lang="ts">
  import { ProgressBar } from "#lib/components/ui";

  /** Progress of a running export; no fraction = indeterminate (the step count is unknown, e.g. while compiling). */
  interface Props {
    step: string;
    fraction: number | null;
    class?: string;
  }

  let { step, fraction, class: className = "" }: Props = $props();
</script>

<div class={className} aria-live="polite">
  <ProgressBar label={step} value={fraction === null ? null : Math.round(fraction * 100)} />
  <p class="mt-2 text-sm text-muted">{step}</p>
</div>
