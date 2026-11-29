<script lang="ts">
  import { setContext, type Snippet } from "svelte";

  /** Sets the default `Badge` size for the badges rendered inside it only (e.g. `ExpandableCard`'s chip row), so siblings and dialogs keep theirs. */
  interface Props {
    size: "xs" | "sm" | "auto";
    children?: Snippet;
  }

  let { size, children }: Props = $props();
  // The scope's size is fixed for its lifetime, like a context value.
  // svelte-ignore state_referenced_locally
  setContext("badgeSize", size);
</script>

{@render children?.()}
