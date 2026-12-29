<script module lang="ts">
  /** The outcome of an action on a settings card, with its real severity. */
  export interface Notice {
    severity: "success" | "info" | "danger";
    text: string;
  }
</script>

<script lang="ts">
  /** A card's own message, shown where the action was taken; the teacher can close it. */
  import { Alert } from "#lib/components/ui";

  let { notice = $bindable(null), class: className = "" }: { notice?: Notice | null; class?: string } = $props();
</script>

{#if notice}
  <Alert severity={notice.severity} class={className} onDismiss={() => (notice = null)}>{notice.text}</Alert>
{/if}
