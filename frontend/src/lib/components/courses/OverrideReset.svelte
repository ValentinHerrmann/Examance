<script lang="ts">
  import { faRotateLeft } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import type { StudentRecord } from "#lib/db/schema";
  import { SYNC_FIELD_LABELS, type SyncField } from "#lib/courses/examOverrides";

  /** A small ↺ beside a table value changed for this exam only (issue #374): takes the course value of *fields* again; nothing shows for unchanged values. */
  interface Props {
    row: StudentRecord;
    fields: readonly SyncField[];
    onReset: (row: StudentRecord, fields: SyncField[]) => void;
  }

  let { row, fields, onReset }: Props = $props();

  let own = $derived(row.rosterStudentId ? fields.filter((f) => row.examOverrides?.includes(f)) : []);
  let label = $derived($t("courses.resetField", { fields: own.map((f) => $t(SYNC_FIELD_LABELS[f])).join(", ") }));
</script>

{#if own.length}
  <!-- The badge look of "this exam only", as a button; an invisible box keeps the tap area large without moving the row. -->
  <button
    type="button"
    class="relative ml-1 inline-flex min-h-0! cursor-pointer items-center rounded-md border-0 bg-info/20 px-1 py-0.5 align-middle text-xs text-info-fg after:absolute after:-inset-2 after:content-[''] hover:bg-info/30"
    title={label}
    aria-label={label}
    onclick={() => onReset(row, own)}><Icon icon={faRotateLeft} /></button>
{/if}
