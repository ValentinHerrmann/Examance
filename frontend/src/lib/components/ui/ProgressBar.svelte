<script lang="ts">
  /** The one progress bar: a native `<progress>` in the theme colours; no `value` = indeterminate (the amount of work is unknown). */
  interface Props {
    /** Done so far, out of `max`; null or missing while unknown. */
    value?: number | null;
    max?: number;
    label?: string;
    /** The slim bar of small notices. */
    thin?: boolean;
    class?: string;
  }

  let { value = null, max = 100, label = undefined, thin = false, class: className = "" }: Props = $props();

  let barClass = $derived(
    `block w-full appearance-none overflow-hidden bg-surface-inset [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-surface-inset [&::-webkit-progress-value]:bg-primary ${thin ? "h-2 rounded-full" : "h-3 rounded-md"} ${className}`
  );
</script>

{#if value === null}
  <progress class={barClass} aria-label={label}></progress>
{:else}
  <progress class={barClass} aria-label={label} {max} {value}></progress>
{/if}
