<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** A course's seating plans on their own tab (issue #219, docs/dev/participation.md): show, choose, edit and export the plans without the participation log; seats show names only. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { page } from "$app/state";
  import { faChair } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, Select, actionIcons } from "#lib/components/ui";
  import CoursePageFrame from "#lib/components/courses/CoursePageFrame.svelte";
  import SeatingEditor from "#lib/components/participation/SeatingEditor.svelte";
  import SeatingExportDialog from "#lib/components/participation/SeatingExportDialog.svelte";
  import SeatingView from "#lib/components/participation/SeatingView.svelte";
  import { classOrder, isActive, loadRoster, membersOf, type CourseMember } from "#lib/courses/courseRoster";
  import { courseYearsText } from "#lib/courses/rollover";
  import type { CourseRecord, SeatingPlan } from "#lib/db/schema";
  import type { Room } from "#lib/participation/rooms";
  import { fetchRooms } from "#lib/participation/roomsApi";
  import { activeSeatingPlan, applyRoom } from "#lib/participation/seating";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { courseHref } from "#lib/utils/links";

  let courseId = $derived(page.params.id ?? "");
  let course = $state.raw<CourseRecord | undefined>(undefined);
  let members = $state.raw<CourseMember[]>([]);
  let rooms = $state.raw<Room[]>([]);
  let loaded = $state(false);
  let loadError = $state("");
  let actionError = $state("");
  let editor: ReturnType<typeof SeatingEditor> | undefined = $state();
  let exporter: ReturnType<typeof SeatingExportDialog> | undefined = $state();
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;

  let readonly = $derived(!!course?.archivedAt);
  let activeMembers = $derived(members.filter((m) => isActive(m.enrolment)));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  // Plans show their room's current tables; an archived course keeps the tables it had.
  let plans = $derived((course?.seatingPlans ?? []).map((p) => (readonly ? p : applyRoom(p, rooms.find((r) => r.id === p.roomId)))));
  let plan = $derived(activeSeatingPlan(plans, course?.activeSeatingPlanId));

  async function load(id: string) {
    const isStale = guard.begin();
    course = undefined;
    members = [];
    loaded = false;
    loadError = "";
    try {
      await awaitSessionReady();
      // Without the room library the plans show their cached tables.
      const [roster, library] = await Promise.all([loadRoster(key()), fetchRooms().catch(() => null)]);
      if (isStale()) return;
      if (library) rooms = library;
      course = roster.courses.find((c) => c.id === id);
      members = classOrder(membersOf(id, roster));
      loaded = true;
    } catch (err) {
      if (!isStale()) loadError = errorText(err);
    }
  }

  /** The editor passes its unsaved seat names; elsewhere the course's stored ones. */
  function exportPlan(p: SeatingPlan | undefined, seatNames = course?.seatNames) {
    if (p) exporter?.open(p, rooms.find((r) => r.id === p.roomId)?.name, seatNames);
  }

  /** The chosen plan is stored as the course's active plan, so participation and sheets use it too. */
  async function choosePlan(id: string) {
    actionError = "";
    if (readonly || !course) return;
    try {
      course = await courseRepository.update(course, (stored) => ({ ...stored, activeSeatingPlanId: id }), key());
    } catch (err) {
      actionError = errorText(err);
    }
  }

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });
</script>

<CoursePageFrame {courseId} {course} loading={!loaded && !loadError} {loadError} errorTitle={$t("participation.loadFailed")} fallbackTitle={$t("gradebook.tabs.seating")} active="seating" subtitle={course && courseYearsText(course)} helpTopic="participation" onRetry={() => load(courseId)}>
  {#snippet actions()}
    {#if plans.length > 1}
      <div class="w-40 min-w-0">
        <Select size="sm" aria-label={$t("participation.plan")} value={plan?.id ?? ""} disabled={readonly} onchange={(e) => void choosePlan(e.currentTarget.value)}>
          {#each plans as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
        </Select>
      </div>
    {/if}
    {#if plan?.cells.length}<Button size="sm" variant="outlined" icon={actionIcons.download} onClick={() => exportPlan(plan)}>{$t("participation.export.title")}</Button>{/if}
    {#if !readonly && plans.length}<Button size="sm" variant="outlined" icon={faChair} onClick={() => void editor?.open()}>{$t("participation.seatingPlans")}</Button>{/if}
  {/snippet}
  {#snippet children(current)}
    {#if actionError}<Alert severity="danger" class="mb-4" onDismiss={() => (actionError = "")}>{actionError}</Alert>{/if}
    {#if !activeMembers.length}
      <p class="m-0 text-muted">{$t("participation.noStudents")} <a href={courseHref(current.id)} class="text-accent">{$t("participation.toStudents")}</a></p>
    {:else}
      <SeatingView {plan} seatNames={current.seatNames} members={activeMembers} {readonly} onEdit={() => void editor?.open()} />
    {/if}
  {/snippet}
</CoursePageFrame>

{#if course}
  <SeatingEditor bind:this={editor} {course} members={activeMembers} key={key()} onSaved={(next) => (course = next)} onRooms={(next) => (rooms = next)} onExport={exportPlan} />
  <SeatingExportDialog bind:this={exporter} courseId={course.id} courseTitle={course.title} {names} />
{/if}
