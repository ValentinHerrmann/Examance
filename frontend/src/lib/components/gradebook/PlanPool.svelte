<script lang="ts">
  /** The students of `PlanBoard` (#430), as the course's seating plan or as a list: chips to drag onto a group; grouped students are faded with their group number. Dropping a chip here takes the student out of their group. */
  import { createDroppable } from "@dnd-kit/svelte";
  import { faChair, faList } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button } from "#lib/components/ui";
  import { today, type CourseMember } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import { effectiveSeats } from "#lib/participation/seating";
  import { seatLabels } from "#lib/utils/studentQr";
  import SeatGrid from "#lib/components/participation/SeatGrid.svelte";
  import PlanChip from "./PlanChip.svelte";

  interface Props {
    /** Active students in class-list order. */
    members: readonly CourseMember[];
    /** Group number by student id, for grouped students. */
    numbers: ReadonlyMap<string, number>;
    seating?: SeatingPlan;
    /** Nicknames on seats, by student id. */
    seatNames?: Record<string, string>;
    picked: string | null;
    readonly: boolean;
    large: boolean;
    onPick: (studentId: string | null) => void;
    onTakeOut: (studentId: string) => void;
  }

  let { members, numbers, seating, seatNames, picked, readonly, large, onPick, onTakeOut }: Props = $props();

  const drop = createDroppable({
    id: "pool",
    accept: "student",
    get disabled() {
      return readonly;
    },
  });

  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let classmates = $derived([...names.values()]);
  let seats = $derived(seating ? effectiveSeats(seating, today()) : {});
  /** Only students still in the course; a seat of a departed student stays empty. */
  let seated = $derived(Object.fromEntries(Object.entries(seats).filter(([, sid]) => names.has(sid))));
  let hasSeats = $derived(Object.keys(seated).length > 0);
  let view = $state<"seats" | "list">("seats");
  let showSeats = $derived(hasSeats && view === "seats");
  let unseated = $derived(members.map((m) => m.student.id).filter((id) => !Object.values(seated).includes(id)));
  let ids = $derived(members.map((m) => m.student.id));
  let listed = $derived([...ids.filter((id) => !numbers.has(id)), ...ids.filter((id) => numbers.has(id))]);
  let pickedGrouped = $derived(!!picked && numbers.has(picked));
  const nameOf = (id: string) => names.get(id) ?? "";
</script>

<section
  {@attach drop.attach}
  aria-label={$t("gradebook.plan.pool")}
  class="flex min-w-0 flex-col gap-2 rounded-lg border p-3 {drop.isDropTarget ? 'border-primary bg-highlight ring-2 ring-primary' : 'border-line bg-surface-inset'}"
>
  <header class="flex flex-wrap items-center gap-2">
    <h3 class="m-0 flex-1 font-semibold {large ? 'text-xl' : 'text-sm'}">{$t("gradebook.plan.pool")}</h3>
    {#if hasSeats}
      <div class="flex gap-1" role="group" aria-label={$t("gradebook.plan.pool")}>
        <Button size="sm" variant="outlined" icon={faChair} pressed={view === "seats"} onClick={() => (view = "seats")}>{$t("gradebook.plan.seatsView")}</Button>
        <Button size="sm" variant="outlined" icon={faList} pressed={view === "list"} onClick={() => (view = "list")}>{$t("gradebook.plan.listView")}</Button>
      </div>
    {/if}
  </header>
  {#if pickedGrouped && picked && !readonly}
    {@const sid = picked}
    <Button size="sm" variant="outlined" class="self-start" onClick={() => onTakeOut(sid)}>{$t("gradebook.plan.takeOut")}</Button>
  {/if}
  {#if showSeats && seating}
    <SeatGrid grid={seating} mode="source" label={seating.name} seats={seated} cellRem={large ? 7 : 5}>
      {#snippet seat(sid, cell)}<PlanChip dragId="seat:{cell}" studentId={sid} name={nameOf(sid)} labels={seatLabels(nameOf(sid), classmates, seatNames?.[sid])} picked={picked === sid} group={numbers.get(sid)} seat {readonly} {large} onPick={(on) => onPick(on ? sid : null)} />{/snippet}
    </SeatGrid>
    {#if unseated.length}
      <p class="m-0 text-xs text-muted">{$t("gradebook.plan.notSeated")}</p>
      <div class="flex flex-wrap gap-1">{#each unseated as sid (sid)}<PlanChip dragId="pool:{sid}" studentId={sid} name={nameOf(sid)} picked={picked === sid} group={numbers.get(sid)} {readonly} {large} onPick={(on) => onPick(on ? sid : null)} />{/each}</div>
    {/if}
  {:else}
    <div class="flex flex-wrap gap-1">{#each listed as sid (sid)}<PlanChip dragId="pool:{sid}" studentId={sid} name={nameOf(sid)} picked={picked === sid} group={numbers.get(sid)} {readonly} {large} onPick={(on) => onPick(on ? sid : null)} />{/each}</div>
  {/if}
  {#if !readonly}<p class="m-0 text-xs text-muted">{$t("gradebook.plan.poolHint")}</p>{/if}
</section>
