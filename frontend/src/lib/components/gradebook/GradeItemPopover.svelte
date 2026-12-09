<script lang="ts">
  /** A grade column's details behind the slim header's info icon (docs/dev/gradebook.md "Visualisation"): full title, type, category, weight and date, the link to its own page (sheet, exam, participation) and the pen. */
  import { t } from "#lib/i18n";
  import { faArrowRight } from "@fortawesome/free-solid-svg-icons";
  import { Button, Icon, Popover, actionIcons } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { gradeItemDetail } from "#lib/gradebook/itemDetail";
  import { itemCategory } from "#lib/gradebook/schemes";
  import { fmt } from "#lib/utils/format";

  interface Props {
    /** The item and where its icon was clicked; null while closed. */
    info: { item: GradeItemRecord; at: { x: number; y: number } } | null;
    scheme: GradingScheme;
    courseId: string;
    readonly: boolean;
    onEditItem: (item: GradeItemRecord) => void;
    onClose: () => void;
  }

  let { info, scheme, courseId, readonly, onEditItem, onClose }: Props = $props();

  /** Takes the item before closing: `{@const item}` re-reads `info`, which `onClose` sets to null (#412). */
  function edit(item: GradeItemRecord) {
    onClose();
    onEditItem(item);
  }
</script>

<Popover open={!!info} anchorPoint={info?.at ?? null} {onClose} panelClass="w-max max-w-[min(22rem,calc(100vw-1rem))] p-3">
  {#if info}
    {@const item = info.item}
    {@const detail = gradeItemDetail(item, courseId)}
    {@const category = scheme.categories.find((c) => c.id === itemCategory(item, scheme))?.name}
    <p class="m-0 mb-2 text-sm font-semibold {item.excluded ? 'line-through' : ''}">{item.title}</p>
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
      <dt class="text-muted">{$t("gradebook.item.type")}</dt>
      <dd class="m-0">{$t(`gradebook.types.${item.type ?? "other"}`)}</dd>
      {#if category}
        <dt class="text-muted">{$t("gradebook.item.category")}</dt>
        <dd class="m-0">{category}</dd>
      {/if}
      <dt class="text-muted">{$t("gradebook.item.weight")}</dt>
      <dd class="m-0 tabular-nums">×{item.weight ?? 1}</dd>
      {#if item.date}
        <dt class="text-muted">{$t("gradebook.item.date")}</dt>
        <dd class="m-0">{$fmt.date(item.date)}</dd>
      {/if}
    </dl>
    {#if detail.kind === "info"}<p class="m-0 mt-2 text-sm text-muted">{$t("gradebook.table.plainInfo")}</p>{/if}
    <div class="mt-3 flex flex-wrap justify-end gap-2">
      {#if detail.kind === "page"}
        <a href={detail.href} class="inline-flex items-center gap-1 text-sm text-accent" onclick={onClose}>{$t(`gradebook.table.${detail.label}`, { item: item.title ?? "" })}<Icon icon={faArrowRight} class="text-xs" /></a>
      {/if}
      {#if !readonly}
        <Button size="sm" variant="outlined" icon={actionIcons.edit} onClick={() => edit(item)}>{$t("common.edit")}</Button>
      {/if}
    </div>
  {/if}
</Popover>
