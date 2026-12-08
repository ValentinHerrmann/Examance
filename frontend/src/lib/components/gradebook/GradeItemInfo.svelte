<script lang="ts">
  /** The info icon next to a grade column's caption; opens `GradeItemPopover` at the icon. */
  import { t } from "#lib/i18n";
  import { faCircleInfo } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradeItemRecord } from "#lib/db/schema";

  interface Props {
    item: GradeItemRecord;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { item, onInfo }: Props = $props();

  let tip = $derived($t("gradebook.table.aboutItem", { item: item.title ?? "" }));
</script>

<button type="button" class="inline-flex min-h-6 cursor-pointer items-center border-0 bg-transparent p-0.5 align-top text-xs text-subtle hover:text-accent pointer-coarse:min-h-11" title={tip} aria-label={tip} onclick={(e) => onInfo(item, e.currentTarget)}><Icon icon={faCircleInfo} /></button>
