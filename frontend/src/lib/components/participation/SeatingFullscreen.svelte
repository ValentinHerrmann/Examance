<script module lang="ts">
  import { get } from "svelte/store";
  import { isPhone } from "#lib/stores/viewport";

  /** Browser fullscreen on phones only (hides the address and status bar); call from the tap that opens the plan, refusals (iPhone Safari) are ignored. */
  export function enterPhoneFullscreen() {
    if (!get(isPhone) || typeof document === "undefined" || document.fullscreenElement) return;
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
</script>

<script lang="ts">
  /** The seating plan on the whole screen for quick logging (participation page): a `Modal` of size `cover` whose header holds the seating editor, course and period, the lesson date, the plan choice and the save status. It sits below other dialogs and notices, so the quick sheet and Undo open on top; Escape, the close button and leaving browser fullscreen exit. */
  import { onDestroy, onMount, type Snippet } from "svelte";
  import { faChair, faCompress } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Modal, Select } from "#lib/components/ui";
  import type { SeatingPlan } from "#lib/db/schema";
  import LessonDateBar from "./LessonDateBar.svelte";

  interface Props {
    /** Course and period, e.g. "10a · Participation". */
    title: string;
    /** Lesson date (ISO). */
    date: string;
    plans: readonly SeatingPlan[];
    planId: string | undefined;
    onChoosePlan: (id: string) => void;
    /** Opens the seating editor; absent when read-only. */
    onEdit: (() => void) | undefined;
    onExit: () => void;
    /** A failed action of the page (e.g. storing the chosen plan); the page's own alert is hidden under this layer. */
    error?: string;
    /** Save statuses. */
    status?: Snippet;
    /** The plan, filling the rest of the screen. */
    children: Snippet;
  }

  let { title, date = $bindable(), plans, planId, onChoosePlan, onEdit, onExit, error = "", status, children }: Props = $props();

  /** Set once the browser went fullscreen, so leaving it (Android back, system gesture) also leaves the plan. */
  let wentFull = false;

  function onFullscreenChange() {
    if (document.fullscreenElement) wentFull = true;
    else if (wentFull) {
      wentFull = false;
      onExit();
    }
  }

  onMount(() => (wentFull = !!document.fullscreenElement));

  onDestroy(() => {
    if (typeof document !== "undefined" && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  });
</script>

<svelte:document onfullscreenchange={onFullscreenChange} />

<Modal open size="cover" bare focusField={false} {title} {error} {status} closeIcon={faCompress} closeLabel={$t("participation.fullscreen.exit")} onClose={onExit}>
  {#snippet header()}
    <div class="flex flex-wrap items-end gap-x-2 gap-y-1">
      <div class="flex min-w-0 flex-1 basis-40 items-center gap-1 self-center">
        {#if onEdit}
          <Button iconOnly variant="text" severity="secondary" icon={faChair} ariaLabel={$t("participation.seatingPlans")} title={$t("participation.seatingPlans")} onClick={onEdit} />
        {/if}
        <h2 class="m-0 min-w-0 truncate text-base font-medium">{title}</h2>
      </div>
      <LessonDateBar bind:date inline>
        {#if plans.length > 1}
          <div class="w-32 min-w-0">
            <Select size="sm" aria-label={$t("participation.plan")} value={planId ?? ""} onchange={(e) => onChoosePlan(e.currentTarget.value)}>
              {#each plans as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            </Select>
          </div>
        {/if}
      </LessonDateBar>
    </div>
  {/snippet}
  <!-- The bottom gutter keeps the Undo notice off the last row of seats, so the plan never jumps when it appears. -->
  <div class="h-full px-1 pt-1 pb-20">{@render children()}</div>
</Modal>
