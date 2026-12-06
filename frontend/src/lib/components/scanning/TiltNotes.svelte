<script lang="ts">
  /** After an upload: the scans holding tilted pages (stored as scanned), each with a link to `StraightenPagesDialog`. */
  import { t } from "#lib/i18n";
  import { Alert, Button } from "#lib/components/ui";

  interface Props {
    notes: readonly { id: string; label: string; count: number }[];
    onOpen: (id: string, label: string) => void;
  }

  let { notes, onOpen }: Props = $props();
</script>

{#if notes.length}
  <Alert severity="info" class="my-2 xl:my-4" title={$t("scanning.straighten.noteTitle")}>
    <ul class="m-0 ps-5">
      {#each notes as note (note.id)}
        <li>
          {$t("scanning.straighten.note", { student: note.label, count: note.count })}
          <Button variant="text" size="sm" onClick={() => onOpen(note.id, note.label)}>{$t("scanning.straighten.noteLink")}</Button>
        </li>
      {/each}
    </ul>
  </Alert>
{/if}
