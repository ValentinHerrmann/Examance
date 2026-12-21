<script lang="ts">
  /** A grade column's slim caption, in the table header and on the phone chips: the type icon over the short date (struck through when the grade doesn't count). With `onInfo` the caption itself opens the item's details (phones, where a separate info icon costs too much room). */
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Icon } from "#lib/components/ui";
  import type { GradeItemRecord } from "#lib/db/schema";
  import { ITEM_TYPE_ICONS } from "#lib/gradebook/itemTypeIcons";

  interface Props {
    item: GradeItemRecord;
    onInfo?: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { item, onInfo = undefined }: Props = $props();

  let date = $derived(item.date ? $fmt.date(item.date, { day: "2-digit", month: "2-digit" }) : "");
  let tip = $derived($t("gradebook.table.aboutItem", { item: item.title ?? "" }));
</script>

{#if onInfo}
  <button type="button" class="relative flex w-full cursor-pointer flex-col items-center justify-center border-0 bg-transparent p-0 pt-0.5 leading-tight text-inherit pointer-coarse:min-h-11" title={tip} aria-label={tip} onclick={(e) => onInfo?.(item, e.currentTarget)}>
    <Icon icon={ITEM_TYPE_ICONS[item.type ?? "other"]} class="text-xs text-accent" />
    <span class="text-[10px] text-muted tabular-nums {item.excluded ? 'line-through' : ''}">{date}</span>
  </button>
{:else}
  <span class="flex flex-col items-center leading-tight">
    <Icon icon={ITEM_TYPE_ICONS[item.type ?? "other"]} class="text-sm text-accent" />
    <span class="text-xs text-muted tabular-nums {item.excluded ? 'line-through' : ''}">{date}</span>
  </span>
{/if}
