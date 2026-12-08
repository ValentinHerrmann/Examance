<script lang="ts">
  /** One name in a small dialog (docs/dev/participation.md "Editor"): renaming a plan or a room, a student's name on the seat. Kept apart from any picker so choosing and renaming never mix; opened through `open`. */
  import { t } from "#lib/i18n";
  import { ConfirmDialog, Field, TextInput } from "#lib/components/ui";

  interface Props {
    title: string;
    label: string;
    hint?: string;
    /** An empty name is refused; without it, empty means "none". */
    required?: boolean;
    maxlength?: number;
    onSave: (name: string) => void;
  }

  let { title, label, hint, required = false, maxlength = 60, onSave }: Props = $props();

  let shown = $state(false);
  let value = $state("");
  let empty = $derived(!value.trim());

  export function open(initial: string): void {
    value = initial;
    shown = true;
  }

  function confirm() {
    if (required && empty) return;
    shown = false;
    onSave(value.trim());
  }
</script>

<ConfirmDialog open={shown} {title} role="dialog" confirmText={$t("common.save")} cancelText={$t("common.cancel")} confirmDisabled={required && empty} onConfirm={confirm} onCancel={() => (shown = false)}>
  <Field {label} {hint}>
    {#snippet children({ id })}
      <TextInput {id} bind:value {maxlength} invalid={required && empty} autofocus onkeydown={(e) => { if (e.key === "Enter") confirm(); }} />
    {/snippet}
  </Field>
</ConfirmDialog>
