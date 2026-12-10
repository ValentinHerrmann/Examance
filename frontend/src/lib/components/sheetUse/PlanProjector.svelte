<script lang="ts">
  /** The plan of a presentation or project on a projector (#430): `PlanBoard presentation` on the whole screen, so groups, topics and dates can be filled in live in class. Shows only names, seats, groups, dates and topics; no grades, marks or notes. Escape, the close button and leaving browser fullscreen exit. */
  import type { Snippet } from "svelte";
  import { faCompress } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Modal } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import type { SheetPlan } from "#lib/gradebook/sheetPlan";
  import { followFullscreen } from "#lib/utils/fullscreen";
  import PlanBoard from "#lib/components/gradebook/PlanBoard.svelte";

  interface Props {
    /** The sheet use, e.g. "Referat". */
    title: string;
    /** The course, e.g. "10a Physik". */
    context: string;
    plan: SheetPlan;
    /** Active students in class-list order. */
    members: readonly CourseMember[];
    onChange: (plan: SheetPlan) => void;
    seating?: SeatingPlan;
    seatNames?: Record<string, string>;
    readonly?: boolean;
    onExit: () => void;
    /** The save status of the plan. */
    status: Snippet;
  }

  let { title, context, plan, members, onChange, seating, seatNames, readonly = false, onExit, status }: Props = $props();

  followFullscreen(() => onExit());
</script>

<Modal open size="cover" bare focusField={false} {title} {status} closeIcon={faCompress} closeLabel={$t("participation.fullscreen.exit")} onClose={onExit}>
  {#snippet header()}
    <div class="flex min-w-0 flex-wrap items-baseline gap-x-3">
      <h2 class="m-0 min-w-0 truncate text-2xl font-semibold">{title}</h2>
      {#if context}<span class="truncate text-lg text-muted">{context}</span>{/if}
    </div>
  {/snippet}
  <div class="px-2 pt-2 pb-10 sm:px-6">
    <PlanBoard {plan} {members} {seating} {seatNames} schedule presentation {readonly} {onChange} />
  </div>
</Modal>
