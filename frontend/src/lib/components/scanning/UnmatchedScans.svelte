<script lang="ts">
  /** The scans no student could be found for (no readable sticker, an unknown or shared sticker ID): each opens `MergeScansDialog` to assign it. */
  import { t } from "#lib/i18n";
  import { Alert, Button } from "#lib/components/ui";

  interface Props {
    items: readonly { id: string; fallbackCode: string }[];
    onAssign: (id: string) => void;
    /** An upload is saving: assigning waits, or the upload would overwrite it. */
    disabled?: boolean;
  }

  let { items, onAssign, disabled = false }: Props = $props();
</script>

{#if items.length}
  <Alert severity="warning" class="my-2 xl:my-4" title={$t("scanning.unmatched.title")}>
    <p class="m-0 mb-2">{$t("scanning.unmatched.description")}</p>
    <ul class="m-0 ps-5">
      {#each items as item (item.id)}
        <li>
          <span class="font-mono break-all">{item.fallbackCode}</span>
          <Button variant="text" size="sm" {disabled} title={disabled ? $t("scanning.submissionsTable.busy") : undefined} onClick={() => onAssign(item.id)}>{$t("scanning.unmatched.assign")}</Button>
        </li>
      {/each}
    </ul>
  </Alert>
{/if}
