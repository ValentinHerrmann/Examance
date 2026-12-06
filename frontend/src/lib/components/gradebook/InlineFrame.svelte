<script lang="ts">
  /** Stands in for `Modal` when a dialog's form is shown in place (`GradeItemDialog inline`): the same body and footer, no overlay. */
  import type { Snippet } from "svelte";

  interface Props {
    error?: string;
    children?: Snippet;
    footer?: Snippet;
  }

  let { error = "", children, footer }: Props = $props();
</script>

<div class="@container flex flex-col gap-4">
  {@render children?.()}
  {#if error}<p class="m-0 text-sm text-danger-fg" role="alert">{error}</p>{/if}
  <div class="flex flex-wrap justify-end gap-2">{@render footer?.()}</div>
</div>
