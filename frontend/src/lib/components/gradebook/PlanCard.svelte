<script lang="ts">
  /** One group of `PlanBoard` as a card (#430): name, with `schedule` its number, date and topic, and its members as chips; students and other cards are dropped onto it, its handle drags it to another place in the order. */
  import { createDraggable, createDroppable } from "@dnd-kit/svelte";
  import { faArrowDown, faArrowUp, faEllipsisVertical, faGripVertical, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Icon, Menu, MenuItem, TextInput, actionIcons } from "#lib/components/ui";
  import type { PlanRow } from "#lib/gradebook/sheetPlan";
  import PlanChip from "./PlanChip.svelte";

  interface Props {
    row: PlanRow & { team: NonNullable<PlanRow["team"]> };
    /** Position among the groups, from 1; the students show it as their group badge. */
    number: number;
    schedule: boolean;
    readonly: boolean;
    large: boolean;
    picked: string | null;
    canMoveUp: boolean;
    canMoveDown: boolean;
    nameOf: (studentId: string) => string;
    onPick: (studentId: string | null) => void;
    onPlace: (studentId: string) => void;
    onRemoveMember: (studentId: string) => void;
    onSlot: (change: { name?: string; date?: string; topic?: string }) => void;
    /** One place earlier (-1) or later (1) on the card's day. */
    onMove: (step: -1 | 1) => void;
    onRemove: () => void;
  }

  let { row, number, schedule, readonly, large, picked, canMoveUp, canMoveDown, nameOf, onPick, onPlace, onRemoveMember, onSlot, onMove, onRemove }: Props = $props();

  const drop = createDroppable({
    get id() {
      return row.slot.id;
    },
    accept: ["student", "card"],
    get data() {
      return { slotId: row.slot.id, teamId: row.team.id };
    },
    get disabled() {
      return readonly;
    },
  });
  const drag = createDraggable({
    get id() {
      return `card:${row.slot.id}`;
    },
    type: "card",
    get data() {
      return { slotId: row.slot.id, name: row.team.name };
    },
    get disabled() {
      return readonly || !schedule;
    },
  });

  let field = $derived<"sm" | "md">(large ? "md" : "sm");
  let placing = $derived(!!picked && !row.studentIds.includes(picked));
  const value = (e: Event) => (e.currentTarget as HTMLInputElement).value.trim();
</script>

<article
  {@attach drop.attach}
  {@attach drag.attach}
  class="flex min-w-0 flex-col gap-2 rounded-lg border bg-surface-raised shadow-xs transition-shadow {large ? 'p-4' : 'p-3'} {drop.isDropTarget ? 'border-primary ring-2 ring-primary' : 'border-line'} {drag.isDragSource ? 'opacity-40' : ''}"
  aria-label={row.team.name}
>
  <header class="flex min-w-0 items-center gap-1.5">
    {#if schedule && !readonly}
      <span {@attach drag.attachHandle} role="button" tabindex="0" class="-ms-1 inline-flex cursor-grab touch-none items-center rounded p-1 text-muted hover:text-content" aria-label={$t("gradebook.plan.dragCard")} title={$t("gradebook.plan.dragCard")}><Icon icon={faGripVertical} /></span>
    {/if}
    <span class="shrink-0 rounded-full bg-primary/15 px-2 font-semibold tabular-nums {large ? 'text-lg' : 'text-xs'}">{number}</span>
    <TextInput size={field} class="min-w-0 flex-1 font-semibold" value={row.team.name} disabled={readonly} aria-label={$t("gradebook.teams.nameLabel")} onchange={(e: Event) => onSlot({ name: value(e) })} />
    {#if !readonly}
      <Menu label={$t("gradebook.plan.rowActions")} icon={faEllipsisVertical} showLabel={false} chevron={false} align="end" triggerClass="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-surface-inset pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        {#snippet children({ close })}
          {#if schedule}
            <MenuItem icon={faArrowUp} disabled={!canMoveUp} onSelect={() => { close(); onMove(-1); }}>{$t("rubrics.editor.moveUp")}</MenuItem>
            <MenuItem icon={faArrowDown} disabled={!canMoveDown} onSelect={() => { close(); onMove(1); }}>{$t("rubrics.editor.moveDown")}</MenuItem>
          {/if}
          <MenuItem icon={actionIcons.remove} danger onSelect={() => { close(); onRemove(); }}>{$t("gradebook.teams.remove")}</MenuItem>
        {/snippet}
      </Menu>
    {/if}
  </header>
  {#if schedule}
    <div class="flex flex-wrap gap-1.5">
      <TextInput size={field} type="date" class="w-40" value={row.slot.date ?? ""} disabled={readonly} aria-label="{row.team.name}: {$t('gradebook.plan.date')}" onchange={(e: Event) => onSlot({ date: value(e) })} />
      <TextInput size={field} class="min-w-32 flex-1" value={row.slot.topic ?? ""} disabled={readonly} placeholder={$t("gradebook.plan.topic")} aria-label="{row.team.name}: {$t('gradebook.plan.topic')}" onchange={(e: Event) => onSlot({ topic: value(e) })} />
    </div>
    <!-- The projector shows only names, groups, dates and topics. -->
    {#if row.slot.note && !large}
      <p class="m-0 min-w-0 text-sm break-words text-muted"><span class="font-semibold">{$t("gradebook.plan.note")}:</span> {row.slot.note}</p>
    {/if}
  {/if}
  <div class="flex min-h-11 flex-wrap items-center gap-1 rounded-md border border-dashed p-1.5 {drop.isDropTarget ? 'border-primary bg-highlight' : 'border-line'}">
    {#each row.studentIds as sid (sid)}
      <span class="inline-flex max-w-full min-w-0 items-center">
        <PlanChip dragId="card:{row.team.id}:{sid}" studentId={sid} name={nameOf(sid)} picked={picked === sid} {readonly} {large} onPick={(on) => onPick(on ? sid : null)} />
        {#if !readonly}
          <button type="button" class="-ms-1 inline-flex cursor-pointer items-center rounded-full border-0 bg-transparent p-1 text-muted hover:text-content pointer-coarse:p-2" aria-label={$t("gradebook.plan.removeMember", { name: nameOf(sid) })} onclick={() => onRemoveMember(sid)}><Icon icon={faXmark} /></button>
        {/if}
      </span>
    {/each}
    {#if row.studentIds.length === 0 && !placing}<span class="px-1 text-muted {large ? 'text-base' : 'text-sm'}">{$t("gradebook.plan.dropHere")}</span>{/if}
    {#if placing}<Button size={field} variant="text" onClick={() => picked && onPlace(picked)}>{$t("gradebook.plan.placeHere")}</Button>{/if}
  </div>
</article>
