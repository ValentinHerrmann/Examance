<script lang="ts">
  /** One student in `PlanBoard` (#430): dragged (mouse, touch, pen; Space for the keyboard) onto a group, or picked by tap or Enter and then placed; Escape drops the pick. */
  import { createDraggable } from "@dnd-kit/svelte";
  import { t } from "#lib/i18n";
  import { fitLabel } from "#lib/utils/fitLabel";

  interface Props {
    /** Unique among all drag sources of the board: a student can show twice (seat and list). */
    dragId: string;
    studentId: string;
    name: string;
    /** Shorter labels, longest first, for a narrow seat. */
    labels?: readonly string[];
    picked: boolean;
    readonly?: boolean;
    /** Projector size (`PlanBoard presentation`). */
    large?: boolean;
    /** The student's group number, shown as a badge on a faded chip. */
    group?: number;
    /** Fills a seat of the seating plan. */
    seat?: boolean;
    onPick: (picked: boolean) => void;
  }

  let { dragId, studentId, name, labels, picked, readonly = false, large = false, group, seat = false, onPick }: Props = $props();

  const drag = createDraggable({
    get id() {
      return dragId;
    },
    type: "student",
    get data() {
      return { studentId, name };
    },
    get disabled() {
      return readonly;
    },
  });

  function onkeydown(e: KeyboardEvent) {
    if (readonly) return;
    if (e.key === "Enter") {
      e.preventDefault();
      onPick(!picked);
    } else if (e.key === "Escape") onPick(false);
  }

  let size = $derived(large ? "px-3 py-1 text-xl" : "px-2 py-0.5 text-sm");
  /** A seat's text follows the seat's width (its cell is a size container), so the seating plan fits without scrolling. */
  let seatSize = $derived(large ? "text-[length:clamp(0.625rem,16cqw,1.125rem)]" : "text-[length:clamp(0.625rem,14cqw,0.8125rem)]");
  /** Picked stands out, grouped fades back. */
  function toneOf(): string {
    if (picked) return "border-primary bg-highlight font-semibold";
    if (group) return "border-line bg-surface-inset text-muted";
    return "border-line bg-surface-raised shadow-xs";
  }
  let tone = $derived(toneOf());
</script>

<span
  {@attach drag.attach}
  role="button"
  tabindex={readonly ? -1 : 0}
  class="inline-flex min-w-0 touch-none items-center gap-1 rounded-full border select-none {seat ? `w-full justify-center gap-0.5 px-0.5 py-0.5 ${seatSize}` : `max-w-full ${size}`} {tone} {readonly ? '' : 'cursor-grab'} {drag.isDragSource ? 'opacity-40' : ''}"
  aria-pressed={picked}
  aria-label={group ? `${name}, ${$t("gradebook.plan.groupBadge", { n: group })}` : name}
  title={readonly ? name : `${name}: ${$t("gradebook.plan.chipHint")}`}
  onclick={() => !readonly && onPick(!picked)}
  {onkeydown}
>
  {#if labels}<span class="min-w-0 truncate" use:fitLabel={labels}></span>{:else}<span class="truncate">{name}</span>{/if}
  {#if group}<span class="shrink-0 rounded-full bg-surface-raised font-semibold {seat ? 'px-1 text-[0.85em]' : 'px-1.5 text-xs'} tabular-nums text-content">{group}</span>{/if}
</span>
