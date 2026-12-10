<script lang="ts">
  /** The plan of a presentation or project (issue #387): groups, students presenting alone, order, date and topic in `PlanBoard`; saves itself to every column of the use (`saveSheetPlan`), then syncs a live team sign-up link (#434). */
  import { onDestroy, untrack } from "svelte";
  import { faDisplay, faUsersLine } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, SaveStatus } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, SeatingPlan } from "#lib/db/schema";
  import { saveSheetPlan } from "#lib/gradebook/gradebookData";
  import { planRows, type SheetPlan } from "#lib/gradebook/sheetPlan";
  import { createAutosave } from "#lib/utils/autosave";
  import { enterFullscreen } from "#lib/utils/fullscreen";
  import PlanBoard from "#lib/components/gradebook/PlanBoard.svelte";
  import { syncSignup, type SignupLinkState } from "#lib/gradebook/teamSignupSync";
  import { featuresStore } from "#lib/stores/capabilities";
  import PlanProjector from "./PlanProjector.svelte";
  import SignupPanel from "./SignupPanel.svelte";
  import RegradeWarning from "./RegradeWarning.svelte";
  import type { MarkWriter } from "#lib/gradebook/markWriter.svelte";
  import { deletesGrades, gradedStudents, inheritWrites, planImpact, type RegradeImpact } from "#lib/gradebook/teamRegrade";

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
    courseId: string;
    /** The use's `rubricGroup`. */
    group: string;
    /** The team sign-up link: undefined while loading, null when none. */
    signup: SignupLinkState | null | undefined;
    signupError?: string;
    onSignup: (state: SignupLinkState | null) => void;
    /** The page's grade writer: group edits delete or hand over grades through it (`teamRegrade.ts`). */
    writer: MarkWriter;
  }

  let { items, members, readonly = false, title, courseTitle, seating, seatNames, keyOf, onSaved, courseId, group, signup, signupError = "", onSignup, writer }: Props = $props();

  const ids = () => members.map((m) => m.student.id);
  /** The plan as edited; stored normalised, so a reload shows the same rows. */
  let plan = $state.raw<SheetPlan>(untrack(() => ({ teams: items[0]?.teams ?? [], schedule: items[0]?.schedule ?? [] })));

  const signupUse = (current: readonly GradeItemRecord[] = items) => ({ courseId, courseTitle, group, title, items: current, members, gradedIds: gradedStudents(current, writer.entries), key: keyOf() });

  const autosave = createAutosave({
    run: async () => {
      const normal = { teams: plan.teams, schedule: planRows(plan, ids()).map((r) => r.slot) };
      const saved = await saveSheetPlan(items, normal, keyOf());
      onSaved(saved);
      if (!signup) return;
      // Teams that came in meanwhile join the plan; students taken out of groups are free on the link again.
      const synced = await syncSignup(signupUse(saved));
      if (synced?.added) {
        plan = { teams: synced.items[0]?.teams ?? [], schedule: synced.items[0]?.schedule ?? [] };
        onSaved(synced.items);
      }
      onSignup(synced?.state ?? null);
    },
  });

  let projecting = $state(false);
  let signupOpen = $state(false);

  function project() {
    enterFullscreen();
    projecting = true;
  }

  /** A group edit that would delete grades waits for the teacher's confirmation. */
  let pending = $state.raw<{ next: SheetPlan; impact: RegradeImpact } | null>(null);
  let regradeBusy = $state(false);
  let regradeError = $state("");

  function change(next: SheetPlan) {
    const impact = planImpact(plan, next, ids(), items, writer.entries);
    if (deletesGrades(impact)) pending = { next, impact };
    else if (impact.inherit.length) void regroup(next, impact);
    else {
      plan = next;
      autosave.schedule();
    }
  }

  /** Grades first, then the plan: a failed grade write leaves the groups as they were, so grades and groups never drift apart. */
  async function regroup(next: SheetPlan, impact: RegradeImpact): Promise<boolean> {
    const done = await writer.regroup(items, impact.cleared.map((c) => c.studentId), inheritWrites(impact, items, writer.entries));
    if (!done) return false;
    plan = next;
    autosave.schedule();
    await autosave.flush();
    return true;
  }

  async function confirmRegrade() {
    if (!pending) return;
    regradeBusy = true;
    regradeError = "";
    const ok = await regroup(pending.next, pending.impact);
    regradeBusy = false;
    if (ok) pending = null;
    else regradeError = $t("gradebook.regrade.failed");
  }

  onDestroy(() => void autosave.flush());
</script>

<PlanBoard {plan} {members} {seating} {seatNames} schedule {readonly} exportName={items[0]?.rubric?.sheetName} courseId={items[0]?.courseId} onChange={change}>
  {#snippet toolbarEnd()}
    {#if !readonly}<Button size="sm" variant="outlined" icon={faDisplay} title={$t("gradebook.plan.projectorHint")} onClick={project}>{$t("gradebook.plan.projector")}</Button>{/if}
    {#if !readonly && $featuresStore.student_signup}<Button size="sm" variant={signup ? "solid" : "outlined"} icon={faUsersLine} title={$t("gradebook.signup.buttonHint")} onClick={() => (signupOpen = true)}>{signup ? $t("gradebook.signup.buttonLive") : $t("gradebook.signup.button")}</Button>{/if}
    <SaveStatus status={$autosave} />
  {/snippet}
</PlanBoard>

{#if signupOpen}
  <SignupPanel open use={() => signupUse()} linkState={signup} loadError={signupError} onState={onSignup} onClose={() => (signupOpen = false)} />
{/if}

{#if projecting}
  <PlanProjector {title} context={courseTitle} {plan} {members} {seating} {seatNames} {readonly} onChange={change} onExit={() => (projecting = false)}>
    {#snippet status()}<SaveStatus status={$autosave} />{/snippet}
  </PlanProjector>
{/if}

{#if pending}
  <RegradeWarning impact={pending.impact} {members} busy={regradeBusy} error={regradeError} onConfirm={() => void confirmRegrade()} onCancel={() => ((pending = null), (regradeError = ""))} />
{/if}
