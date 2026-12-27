<script lang="ts">
  /** The plan of a presentation or project (issue #387): groups, students presenting alone, order, date and topic in `PlanBoard`; saves itself to every column of the use (`saveSheetPlan`), then syncs a live team sign-up link (#434). Without the planning module (issue #219) only the groups are shown. */
  import { onDestroy, untrack } from "svelte";
  import { faDisplay, faUsersLine } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, SaveStatus } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, SeatingPlan } from "#lib/db/schema";
  import { saveSheetPlan } from "#lib/gradebook/gradebookData";
  import { carryNewGroups, planRows, type SheetPlan } from "#lib/gradebook/sheetPlan";
  import { createAutosave } from "#lib/utils/autosave";
  import { enterFullscreen } from "#lib/utils/fullscreen";
  import PlanBoard from "#lib/components/gradebook/PlanBoard.svelte";
  import { syncNotice, syncSignup, type SignupLinkState } from "#lib/gradebook/teamSignupSync";
  import { featuresStore } from "#lib/stores/capabilities";
  import { moduleOn } from "#lib/modules/modules";
  import PlanProjector from "./PlanProjector.svelte";
  import SignupPanel from "./SignupPanel.svelte";
  import RegradeWarning from "./RegradeWarning.svelte";
  import type { MarkWriter } from "#lib/gradebook/markWriter.svelte";
  import { deletesGrades, gradedStudents, inheritWrites, planImpact, type InheritWrite, type RegradeImpact } from "#lib/gradebook/teamRegrade";
  import { teamOf } from "#lib/gradebook/teams";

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
    /** What a sign-up sync added or left out, for the page's notice. */
    onNotice?: (text: string) => void;
    /** The page's grade writer: group edits delete or hand over grades through it (`teamRegrade.ts`). */
    writer: MarkWriter;
  }

  let { items, members, readonly = false, title, courseTitle, seating, seatNames, keyOf, onSaved, courseId, group, signup, signupError = "", onSignup, onNotice, writer }: Props = $props();

  const ids = () => members.map((m) => m.student.id);
  /** The plan as edited; stored normalised, so a reload shows the same rows. */
  let plan = $state.raw<SheetPlan>(untrack(() => ({ teams: items[0]?.teams ?? [], schedule: items[0]?.schedule ?? [] })));

  const signupUse = (current: readonly GradeItemRecord[] = items) => ({ courseId, courseTitle, group, title, items: current, members, gradedIds: gradedStudents(current, writer.entries), key: keyOf() });

  const autosave = createAutosave({
    run: async () => {
      const base = plan;
      const normal = { teams: plan.teams, schedule: planRows(plan, ids()).map((r) => r.slot) };
      const saved = await saveSheetPlan(items, normal, keyOf());
      onSaved(saved);
      if (!signup) return;
      // Teams that came in meanwhile join the plan; students taken out of groups are free on the link again.
      const synced = await syncSignup(signupUse(saved));
      if (synced?.added.length) {
        // Edits made while saving stay; only the new groups join them.
        plan = carryNewGroups(plan, base, { teams: synced.items[0]?.teams ?? [], schedule: synced.items[0]?.schedule ?? [] }, ids());
        onSaved(synced.items);
      }
      const notice = syncNotice(synced);
      if (notice) onNotice?.(notice);
      // Thrown only now, so the new groups are in the open plan; the known link stays.
      if (synced?.error) throw synced.error;
      onSignup(synced?.state ?? null);
    },
  });

  let projecting = $state(false);
  let signupOpen = $state(false);
  let signupOn = $derived(!!$featuresStore.student_signup && $moduleOn("team_signup"));

  function project() {
    enterFullscreen();
    projecting = true;
  }

  /** A group edit that would delete grades waits for the teacher's confirmation; *base* is the plan it was made on. */
  let pending = $state.raw<{ base: SheetPlan; next: SheetPlan; impact: RegradeImpact } | null>(null);
  let regradeBusy = $state(false);
  let regradeError = $state("");

  /** A queued hand-over is dropped when the student left that group again before it ran. */
  const stillIn = (w: InheritWrite) => teamOf(plan.teams, w.studentId)?.id === w.teamId;

  /** The plan changes at once, so the next edit builds on it; joiners' inherited values follow in the writer's queue. */
  function change(next: SheetPlan) {
    const impact = planImpact(plan, next, ids(), items, writer.entries);
    if (deletesGrades(impact)) {
      pending = { base: plan, next, impact };
      return;
    }
    const inherit = inheritWrites(impact, items, writer.entries);
    plan = next;
    autosave.schedule();
    if (inherit.length) void writer.regroup(items, [], inherit, stillIn);
  }

  /** Deletes first, then the plan; groups a sign-up added meanwhile are carried over. A failed delete keeps the groups and the dialog, which then lists what is left. */
  async function confirmRegrade() {
    if (!pending) return;
    const { base, next } = pending;
    const current = plan;
    const target = carryNewGroups(next, base, current, ids());
    const impact = planImpact(current, target, ids(), items, writer.entries);
    regradeBusy = true;
    regradeError = "";
    const done = await writer.regroup(items, impact.cleared.map((c) => c.studentId), inheritWrites(impact, items, writer.entries), stillIn);
    regradeBusy = false;
    if (!done) {
      pending = { base: current, next: target, impact: planImpact(current, target, ids(), items, writer.entries) };
      regradeError = $t("gradebook.regrade.failed");
      return;
    }
    plan = carryNewGroups(target, current, plan, ids());
    pending = null;
    autosave.schedule();
    await autosave.flush();
  }

  onDestroy(() => void autosave.flushUnsaved());
</script>

<PlanBoard {plan} {members} {seating} {seatNames} schedule={$moduleOn("sheet_planning")} {readonly} exportName={items[0]?.rubric?.sheetName} courseId={items[0]?.courseId} onChange={change}>
  {#snippet toolbarEnd()}
    {#if !readonly && $moduleOn("sheet_planning")}<Button size="sm" variant="outlined" icon={faDisplay} title={$t("gradebook.plan.projectorHint")} onClick={project}>{$t("gradebook.plan.projector")}</Button>{/if}
    {#if !readonly && (signupOn || signup)}<Button size="sm" variant={signup ? "solid" : "outlined"} icon={faUsersLine} title={$t("gradebook.signup.buttonHint")} onClick={() => (signupOpen = true)}>{signup ? $t("gradebook.signup.buttonLive") : $t("gradebook.signup.button")}</Button>{/if}
    <SaveStatus status={$autosave} />
  {/snippet}
</PlanBoard>

{#if signupOpen}
  <SignupPanel open canChange={signupOn} use={() => signupUse()} linkState={signup} loadError={signupError} onState={onSignup} onClose={() => (signupOpen = false)} />
{/if}

{#if projecting}
  <PlanProjector {title} context={courseTitle} {plan} {members} {seating} {seatNames} {readonly} onChange={change} onExit={() => (projecting = false)}>
    {#snippet status()}<SaveStatus status={$autosave} />{/snippet}
  </PlanProjector>
{/if}

{#if pending}
  <RegradeWarning impact={pending.impact} {members} busy={regradeBusy} error={regradeError} onConfirm={() => void confirmRegrade()} onCancel={() => ((pending = null), (regradeError = ""))} />
{/if}
