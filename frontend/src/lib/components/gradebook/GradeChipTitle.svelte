<script lang="ts">
  /** A grade chip's caption on the phone cards: the item's title (a link where it has a page, as in the table header), its date, weight and category. */
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { gradeItemDetail } from "#lib/gradebook/itemDetail";
  import { itemCategory } from "#lib/gradebook/schemes";

  interface Props {
    scheme: GradingScheme;
    item: GradeItemRecord;
    courseId: string;
  }

  let { scheme, item, courseId }: Props = $props();

  let detail = $derived(gradeItemDetail(item, courseId));
  let category = $derived(scheme.categories.find((c) => c.id === itemCategory(item, scheme))?.name ?? "");
  let date = $derived(item.date ? new Date(item.date).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : "");
  let meta = $derived([date, item.weight !== undefined && item.weight !== 1 ? "×" + String(item.weight) : "", category].filter(Boolean).join(" · "));
</script>

<span class="block px-1 pt-0.5 leading-tight">
  {#if detail.kind === "page"}
    <a href={detail.href} class="block truncate text-xs font-medium text-accent {item.excluded ? 'line-through' : ''}">{item.title}</a>
  {:else}
    <span class="block truncate text-xs font-medium {item.excluded ? 'line-through' : ''}">{item.title}</span>
  {/if}
  <span class="block truncate text-[10px] text-muted" title={meta}>{meta}</span>
</span>
