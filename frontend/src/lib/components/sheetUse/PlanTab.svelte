<script lang="ts">
  /** The plan of a presentation or project (issue #387): groups, students presenting alone, order, date and topic in `PlanBoard`; saves itself to every column of the use (`saveSheetPlan`). */
  import { onDestroy, untrack } from "svelte";
  import { faDisplay } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, SaveStatus } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, SeatingPlan } from "#lib/db/schema";
  import { saveSheetPlan } from "#lib/gradebook/gradebookData";
  import { planRows, type SheetPlan } from "#lib/gradebook/sheetPlan";
  import { createAutosave } from "#lib/utils/autosave";
  import { enterFullscreen } from "#lib/utils/fullscreen";
  import PlanBoard from "#lib/components/gradebook/PlanBoard.svelte";
  import PlanProjector from "./PlanProjector.svelte";

  interface Props {
    items: readonly GradeItemRecord[];
    /** Active students in class-list order. */
    members: readonly CourseMember[];
    readonly?: boolean;
    /** The sheet use and its course, for the projector view's heading. */
    title: string;
    courseTitle: string;
    /** The course's active seating plan and seat nicknames, the students' default view. */
    seating?: SeatingPlan;
    seatNames?: Record<string, string>;
    keyOf: () => CryptoKey | null;
    onSaved: (items: GradeItemRecord[]) => void;
  }

  let { items, members, readonly = false, title, courseTitle, seating, seatNames, keyOf, onSaved }: Props = $props();

  const ids = () => members.map((m) => m.student.id);
  /** The plan as edited; stored normalised, so a reload shows the same rows. */
  let plan = $state.raw<SheetPlan>(untrack(() => ({ teams: items[0]?.teams ?? [], schedule: items[0]?.schedule ?? [] })));

  const autosave = createAutosave({
    run: async () => {
      const normal = { teams: plan.teams, schedule: planRows(plan, ids()).map((r) => r.slot) };
      onSaved(await saveSheetPlan(items, normal, keyOf()));
    },
  });

  let projecting = $state(false);

  function project() {
    enterFullscreen();
    projecting = true;
  }

  function change(next: SheetPlan) {
    plan = next;
    autosave.schedule();
  }

  onDestroy(() => void autosave.flush());
</script>

<div class="flex flex-col gap-3">
  <div class="flex items-start gap-3">
    <p class="m-0 flex-1 text-sm text-muted">{$t("gradebook.plan.hint")}</p>
    {#if !readonly}<Button size="sm" variant="outlined" icon={faDisplay} title={$t("gradebook.plan.projectorHint")} onClick={project}>{$t("gradebook.plan.projector")}</Button>{/if}
    <SaveStatus status={$autosave} />
  </div>
  <PlanBoard {plan} {members} {seating} {seatNames} schedule {readonly} exportName={items[0]?.rubric?.sheetName} courseId={items[0]?.courseId} onChange={change} />
</div>

{#if projecting}
  <PlanProjector {title} context={courseTitle} {plan} {members} {seating} {seatNames} {readonly} onChange={change} onExit={() => (projecting = false)}>
    {#snippet status()}<SaveStatus status={$autosave} />{/snippet}
  </PlanProjector>
{/if}
