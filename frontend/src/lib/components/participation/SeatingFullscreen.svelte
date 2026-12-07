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
  /** The seating plan on the whole screen for quick logging (participation page): a slim bar with exit, the seating editor, the course and period, the lesson date, the plan choice and the save status over the plan. Sits below dialogs and notices, so the quick sheet and Undo open on top. Escape (with no dialog open) and leaving browser fullscreen exit too. */
  import { onDestroy, onMount, type Snippet } from "svelte";
  import { faChair, faCompress } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Select } from "#lib/components/ui";
  import type { SeatingPlan } from "#lib/db/schema";
  import { lockScroll } from "#lib/utils/scrollLock";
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
    /** Save statuses. */
    status?: Snippet;
    /** The plan, filling the rest of the screen. */
    children: Snippet;
  }

  let { title, date = $bindable(), plans, planId, onChoosePlan, onEdit, onExit, status, children }: Props = $props();

  let release: (() => void) | undefined;
  /** Set once the browser went fullscreen, so leaving it (Android back, system gesture) also leaves the plan. */
  let wentFull = false;

  function onFullscreenChange() {
    if (document.fullscreenElement) wentFull = true;
    else if (wentFull) {
      wentFull = false;
      onExit();
    }
  }

  function onKeydown(event: KeyboardEvent) {
    // A dialog over the plan (quick sheet, editor) takes Escape for itself.
    if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[aria-modal="true"]:not([data-seating-fullscreen])')) onExit();
  }

  onMount(() => {
    release = lockScroll();
    wentFull = !!document.fullscreenElement;
  });

  onDestroy(() => {
    release?.();
    if (typeof document !== "undefined" && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  });
</script>

<svelte:window onkeydown={onKeydown} />
<svelte:document onfullscreenchange={onFullscreenChange} />

<div
  class="fixed inset-0 flex flex-col bg-surface-base text-content pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
  style="z-index: calc(var(--z-dropdown) - 1)"
  role="dialog"
  aria-modal="true"
  aria-label={title}
  data-seating-fullscreen
>
  <div class="flex shrink-0 flex-wrap items-end gap-x-2 gap-y-1 border-b border-line px-2 py-1.5">
    <div class="flex min-w-0 flex-1 basis-48 items-center gap-1 self-center">
      <Button iconOnly variant="text" severity="secondary" icon={faCompress} ariaLabel={$t("participation.fullscreen.exit")} title={$t("participation.fullscreen.exit")} onClick={onExit} />
      {#if onEdit}
        <Button iconOnly variant="text" severity="secondary" icon={faChair} ariaLabel={$t("participation.seatingPlans")} title={$t("participation.seatingPlans")} onClick={onEdit} />
      {/if}
      <span class="min-w-0 truncate font-medium">{title}</span>
      <span class="ms-auto flex shrink-0 items-center gap-1">{@render status?.()}</span>
    </div>
    <LessonDateBar bind:date inline>
      {#if plans.length > 1}
        <div class="w-36 min-w-0">
          <Select size="sm" aria-label={$t("participation.plan")} value={planId ?? ""} onchange={(e) => onChoosePlan(e.currentTarget.value)}>
            {#each plans as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
          </Select>
        </div>
      {/if}
    </LessonDateBar>
  </div>
  <div class="min-h-0 flex-1 p-1">{@render children()}</div>
</div>
