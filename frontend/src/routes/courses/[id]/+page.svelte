<script lang="ts">
  /** One course (issue #374): its students with time extension and large print, the class-list import, leaving students, the move into the next school year and the exams written in it. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { faForward, faUserPlus } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, ConfirmDialog, Menu, MenuItem, PageHeader, PageShell, Panel, Spinner, actionIcons } from "#lib/components/ui";
  import CourseFormDialog from "#lib/components/courses/CourseFormDialog.svelte";
  import CourseRoster from "#lib/components/courses/CourseRoster.svelte";
  import CourseTabs from "#lib/components/courses/CourseTabs.svelte";
  import RolloverDialog from "#lib/components/courses/RolloverDialog.svelte";
  import StudentEditDialog from "#lib/components/students/StudentEditDialog.svelte";
  import StudentImport from "#lib/components/students/StudentImport.svelte";
  import type { CourseRecord, ExamRecord, StudentRecord } from "#lib/db/schema";
  import { addTypedStudent, applyCourseImport, asListRow, loadRoster, membersOf, type RosterData } from "#lib/courses/courseRoster";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { examRepository } from "#lib/repositories/examRepository";
  import type { ImportPlan } from "#lib/students/classList";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { compareText } from "#lib/utils/listSort";
  import { courseHref, examHref, studentsHref } from "#lib/utils/links";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";

  let courseId = $derived(page.params.id ?? "");
  let data = $state.raw<RosterData | null>(null);
  let exams = $state.raw<ExamRecord[]>([]);
  let loadError = $state("");
  let editing = $state(false);
  let adding = $state(false);
  let rolling = $state(false);
  let deleting = $state(false);
  let busy = $state(false);
  let actionError = $state("");
  const guard = createLoadGuard();

  let course = $derived<CourseRecord | undefined>(data?.courses.find((c) => c.id === courseId));
  let members = $derived(data ? membersOf(courseId, data) : []);
  let rows = $derived(members.map(asListRow));
  let readonly = $derived(!!course?.archivedAt);
  let predecessor = $derived(course?.predecessorId ? data?.courses.find((c) => c.id === course?.predecessorId) : undefined);
  let successors = $derived(data?.courses.filter((c) => c.predecessorId === courseId) ?? []);

  const key = () => get(sessionStore).sessionKey;

  async function load(id: string, clear = true) {
    const isStale = guard.begin();
    if (clear) data = null;
    loadError = "";
    try {
      await awaitSessionReady();
      const [roster, allExams] = await Promise.all([loadRoster(key()), examRepository.getAll(key())]);
      if (isStale()) return;
      data = roster;
      exams = allExams.filter((e) => e.courseId === id).sort((a, b) => compareText(b.createdAt ?? "", a.createdAt ?? ""));
    } catch (err) {
      if (!isStale()) loadError = err instanceof Error ? err.message : String(err);
    }
  }

  const reload = () => load(courseId, false);

  async function act(work: () => Promise<void>) {
    busy = true;
    actionError = "";
    try {
      await work();
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  const setArchived = (on: boolean) => act(async () => {
    if (!course) return;
    await courseRepository.update(course, (stored) => ({ ...stored, archivedAt: on ? new Date().toISOString() : null }), key());
    await reload();
  });

  const removeCourse = () => act(async () => {
    await courseRepository.delete(courseId, { group: newTrashGroup() });
    deleting = false;
    await goto("/courses");
  });

  const importPlan = (plan: ImportPlan) => applyCourseImport(courseId, plan, members, key());
  const addStudent = (row: StudentRecord) => addTypedStudent(courseId, row, members, key());

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });
</script>

<svelte:head>
  <title>{course?.title ?? $t("courses.title")} — Examance</title>
</svelte:head>

<PageShell width="fluid">
  {#if loadError}
    <Alert severity="danger" title={$t("courses.loadFailed")}>
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={reload}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if data === null}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else if !course}
    <Alert severity="warning" title={$t("courses.detail.notFound")}>
      <a href="/courses" class="text-accent">{$t("courses.detail.back")}</a>
    </Alert>
  {:else}
    <PageHeader
      level="h1"
      title={course.title}
      subtitle={[course.subject, course.schoolYear, course.grade && $t("courses.detail.grade", { grade: course.grade })].filter(Boolean).join(" · ") || undefined}
      back={{ href: "/courses", label: $t("courses.detail.back") }}
      helpTopic="courses"
    >
      {#snippet actions()}
        {#if !readonly}
          <Button variant="outlined" icon={faUserPlus} onClick={() => (adding = true)}>{$t("courses.detail.addStudent")}</Button>
          <Button variant="outlined" icon={faForward} onClick={() => (rolling = true)}>{$t("courses.detail.rollover")}</Button>
        {/if}
        <Menu label={$t("courses.detail.more")} icon={actionIcons.more} align="end">
          <MenuItem icon={actionIcons.edit} disabled={busy} onSelect={() => (editing = true)}>{$t("courses.detail.edit")}</MenuItem>
          {#if readonly}
            <MenuItem icon={actionIcons.unarchive} disabled={busy} onSelect={() => setArchived(false)}>{$t("courses.detail.unarchive")}</MenuItem>
          {:else}
            <MenuItem icon={actionIcons.archive} disabled={busy} onSelect={() => setArchived(true)}>{$t("courses.detail.archive")}</MenuItem>
          {/if}
          <MenuItem icon={actionIcons.delete} danger disabled={busy} onSelect={() => (deleting = true)}>{$t("courses.detail.delete")}</MenuItem>
        </Menu>
      {/snippet}
    </PageHeader>

    <CourseTabs {courseId} active="students" />
    {#if actionError}<Alert severity="danger" class="mb-4" onDismiss={() => (actionError = "")}>{actionError}</Alert>{/if}
    {#if readonly}<Alert severity="info" class="mb-4">{$t("courses.detail.archivedNote")}</Alert>{/if}
    {#if course.notes}<p class="mt-0 mb-4 text-sm whitespace-pre-line text-muted">{course.notes}</p>{/if}

    <!-- The side panels sit in a row above the table, so the table gets the full width. -->
    <div class="mb-4 grid min-w-0 grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      {#if !readonly}
        <div class="min-w-0 md:col-span-2 xl:col-span-1">
          <StudentImport students={rows} apply={importPlan} intro={$t("courses.import.intro")} storedNote={$t("courses.import.storedNote")} onImported={reload} />
        </div>
      {/if}
      <Panel title={$t("courses.detail.exams")}>
        {#if exams.length === 0}
          <p class="m-0 text-sm text-muted">{$t("courses.detail.noExams")}</p>
        {:else}
          <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {#each exams as exam (exam.id)}
              <li class="flex flex-wrap gap-x-2">
                <a href={examHref(exam.id)} class="text-accent">{exam.title}</a>
                <a href={studentsHref(exam.id)} class="text-muted">{$t("courses.detail.examStudents")}</a>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
      {#if predecessor || successors.length}
        <Panel title={$t("courses.detail.years")}>
          <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {#if predecessor}<li>{$t("courses.detail.previous")}: <a href={courseHref(predecessor.id)} class="text-accent">{predecessor.title}</a> {predecessor.schoolYear ?? ""}</li>{/if}
            {#each successors as next (next.id)}<li>{$t("courses.detail.next")}: <a href={courseHref(next.id)} class="text-accent">{next.title}</a> {next.schoolYear ?? ""}</li>{/each}
          </ul>
        </Panel>
      {/if}
    </div>
    <Panel title={$t("courses.detail.students", { count: members.length })}>
      <CourseRoster {course} {members} courses={data.courses} enrolments={data.enrolments} {readonly} onChanged={reload} />
    </Panel>
  {/if}
</PageShell>

{#if editing && course}
  <CourseFormDialog {course} onSaved={() => ((editing = false), reload())} onClose={() => (editing = false)} />
{/if}
{#if adding}
  <StudentEditDialog students={[]} all={rows} hasSubmission={() => false} create={addStudent} onSaved={() => ((adding = false), reload())} onClose={() => (adding = false)} />
{/if}
{#if rolling && course}
  <RolloverDialog {course} {members} onDone={(next) => ((rolling = false), goto(courseHref(next.id)))} onClose={() => (rolling = false)} />
{/if}
<ConfirmDialog
  open={deleting}
  title={$t("courses.detail.deleteTitle")}
  message={$t("courses.detail.deleteMessage", { course: course?.title ?? "", days: TRASH_DAYS })}
  confirmText={$t("courses.detail.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  error={actionError}
  onConfirm={removeCourse}
  onCancel={() => (deleting = false)}
/>
