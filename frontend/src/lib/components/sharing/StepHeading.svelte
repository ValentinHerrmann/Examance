<script lang="ts">
  /** A numbered step's heading on the send page (exam results and criterion sheets). */
  interface Props {
    n: number;
    title: string;
    class?: string;
  }

  let { n, title, class: className = "mt-0 mb-4" }: Props = $props();
</script>

<h2 class="{className} text-base font-semibold">
  <span class="inline-flex items-center gap-2">
    <span class="inline-flex size-6 items-center justify-center rounded-full bg-highlight text-sm font-semibold text-on-highlight tabular-nums">{n}</span>
    {title}
  </span>
</h2>
