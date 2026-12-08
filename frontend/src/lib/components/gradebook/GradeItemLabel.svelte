<script lang="ts">
  /** A grade column's slim caption, in the table header and on the phone chips: the type icon over the short date (struck through when the grade doesn't count). */
  import { Icon } from "#lib/components/ui";
  import type { GradeItemRecord } from "#lib/db/schema";
  import { ITEM_TYPE_ICONS } from "#lib/gradebook/itemTypeIcons";

  interface Props {
    item: GradeItemRecord;
  }

  let { item }: Props = $props();

  let date = $derived(item.date ? new Date(item.date).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : "");
</script>

<span class="flex flex-col items-center leading-tight">
  <Icon icon={ITEM_TYPE_ICONS[item.type ?? "other"]} class="text-sm text-accent" />
  <span class="text-xs text-muted tabular-nums {item.excluded ? 'line-through' : ''}">{date}</span>
</span>
