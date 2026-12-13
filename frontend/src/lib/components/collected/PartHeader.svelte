<script lang="ts">
  /** A part's heading in a collected grade's table (issue #443): title, date and maximum; a tap edits the part. */
  import { t } from "#lib/i18n";
  import type { CollectedPart } from "#lib/db/schema";
  import { formatDate } from "#lib/utils/format";

  interface Props {
    part: CollectedPart;
    readonly: boolean;
    onEdit: (part: CollectedPart) => void;
  }

  let { part, readonly, onEdit }: Props = $props();
</script>

<button type="button" class="flex flex-col items-start rounded-md px-1 text-start pointer-coarse:min-h-11 pointer-coarse:justify-center hover:bg-surface-inset disabled:hover:bg-transparent" disabled={readonly} aria-label={$t("collected.scores.editPart", { part: part.title })} onclick={() => onEdit(part)}>
  <span class="font-semibold">{part.title}</span>
  <span class="text-xs font-normal text-muted">{formatDate(part.date)} · /{part.maxPoints}</span>
</button>
