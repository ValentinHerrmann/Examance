<script lang="ts">
  /** The seating plan on the whole screen for quick logging (participation page): a `Modal` of size `cover` whose header holds the page's controls (period, view switch, seating plans, symbols), course and period, the lesson date, the plan choice and the save status. It sits below other dialogs and notices, so the quick sheet and Undo open on top; Escape, the close button and leaving browser fullscreen exit. */
  import type { Snippet } from "svelte";
  import { faCompress } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Modal, Select } from "#lib/components/ui";
  import type { SeatingPlan } from "#lib/db/schema";
  import { followFullscreen } from "#lib/utils/fullscreen";
  import LessonDateBar from "./LessonDateBar.svelte";

  interface Props {
    /** Course and period, e.g. "10a · Participation". */
    title: string;
    /** Lesson date (ISO). */
    date: string;
    plans: readonly SeatingPlan[];
    planId: string | undefined;
    onChoosePlan: (id: string) => void;
    onExit: () => void;
    /** A failed action of the page (e.g. storing the chosen plan); the page's own alert is hidden under this layer. */
    error?: string;
    /** The page's controls, shared with the list view. */
    tools?: Snippet;
    /** Save statuses. */
    status?: Snippet;
    /** The plan, filling the rest of the screen. */
    children: Snippet;
  }

  let { title, date = $bindable(), plans, planId, onChoosePlan, onExit, error = "", status, tools, children }: Props = $props();

  followFullscreen(() => onExit());
</script>

<Modal open size="cover" bare focusField={false} {title} {error} {status} closeIcon={faCompress} closeLabel={$t("participation.fullscreen.exit")} onClose={onExit}>
  {#snippet header()}
    <div class="flex flex-wrap items-end gap-x-2 gap-y-1">
      <h2 class="m-0 min-w-0 flex-1 basis-40 self-center truncate text-base font-medium">{title}</h2>
      {@render tools?.()}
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
