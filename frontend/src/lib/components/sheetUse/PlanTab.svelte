<script lang="ts">
  /** The plan of a presentation or project (issue #387): groups, students presenting alone, order, date and topic in `PlanBoard`; saves itself to every column of the use (`saveSheetPlan`). */
  import { onDestroy, untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { SaveStatus } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord } from "#lib/db/schema";
  import { saveSheetPlan } from "#lib/gradebook/gradebookData";
  import { planRows, type SheetPlan } from "#lib/gradebook/sheetPlan";
  import { createAutosave } from "#lib/utils/autosave";
  import PlanBoard from "#lib/components/gradebook/PlanBoard.svelte";

  interface Props {
    items: readonly GradeItemRecord[];
    /** Active students in class-list order. */
    members: readonly CourseMember[];
    readonly?: boolean;
    keyOf: () => CryptoKey | null;
    onSaved: (items: GradeItemRecord[]) => void;
  }

  let { items, members, readonly = false, keyOf, onSaved }: Props = $props();

  const ids = () => members.map((m) => m.student.id);
  /** The plan as edited; stored normalised, so a reload shows the same rows. */
  let plan = $state.raw<SheetPlan>(untrack(() => ({ teams: items[0]?.teams ?? [], schedule: items[0]?.schedule ?? [] })));

  const autosave = createAutosave({
    run: async () => {
      const normal = { teams: plan.teams, schedule: planRows(plan, ids()).map((r) => r.slot) };
      onSaved(await saveSheetPlan(items, normal, keyOf()));
    },
  });

  function change(next: SheetPlan) {
    plan = next;
    autosave.schedule();
  }

  onDestroy(() => void autosave.flush());
</script>

<div class="flex flex-col gap-3">
  <div class="flex items-start gap-3">
    <p class="m-0 flex-1 text-sm text-muted">{$t("gradebook.plan.hint")}</p>
    <SaveStatus status={$autosave} />
  </div>
  <PlanBoard {plan} {members} schedule {readonly} exportName={items[0]?.rubric?.sheetName} courseId={items[0]?.courseId} onChange={change} />
</div>
