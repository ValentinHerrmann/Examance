<script lang="ts">
  import { Field, TextInput } from "#lib/components/ui";

  let { hint = undefined, error = undefined, required = false }: { hint?: string; error?: string; required?: boolean } = $props();
</script>

<Field label="Name" {hint} {error} {required}>
  {#snippet children({ id })}<TextInput {id} />{/snippet}
</Field>
