<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** One course (issue #374): its students with time extension and large print, the class-list import, leaving students, the move into the next school year and the exams written in it. */
  import { tick, untrack } from "svelte";
  import { get } from "svelte/store";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { faFileImport, faForward, faUserPlus } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, ConfirmDialog, Menu, MenuItem, Card, actionIcons } from "#lib/components/ui";
  import CourseFormDialog from "#lib/components/courses/CourseFormDialog.svelte";
  import CoursePageFrame from "#lib/components/courses/CoursePageFrame.svelte";
  import CourseRoster from "#lib/components/courses/CourseRoster.svelte";
  import RolloverDialog from "#lib/components/courses/RolloverDialog.svelte";
  import StudentEditDialog from "#lib/components/students/StudentEditDialog.svelte";
  import StudentImport from "#lib/components/students/StudentImport.svelte";
  import type { CourseRecord, ExamRecord, StudentRecord } from "#lib/db/schema";
  import { courseSpan, courseYearsText } from "#lib/courses/rollover";
  import { addTypedStudent, applyCourseImport, asListRow, classOrder, loadRoster, membersOf, type ImportProgress, type RosterData } from "#lib/courses/courseRoster";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { examRepository } from "#lib/repositories/examRepository";
  import type { ImportPlan } from "#lib/students/classList";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { askConfirm } from "#lib/stores/appDialogs";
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
  /** The course is gone: its import closes, so nothing asks on the way out. */
  let deleted = $state(false);
  let importing = $state(false);
  /** The import on the page of an empty course holds a text, a preview or an error. */
  let importActive = $state(false);
  let imported = $state<{ add: number; update: number } | null>(null);
  let importedLine: HTMLElement | undefined = $state();
  let busy = $state(false);
  /** A class list is being written: archiving, deleting or moving the course now would not stop it. */
  let savingImport = $state(false);
  let menuLocked = $derived(busy || savingImport);
  let actionError = $state("");
  const guard = createLoadGuard();

  let course = $derived<CourseRecord | undefined>(data?.courses.find((c) => c.id === courseId));
  let members = $derived(data ? membersOf(courseId, data) : []);
  let rows = $derived(members.map(asListRow));
  let readonly = $derived(!!course?.archivedAt);
  // A half-saved import fills the course while its rest and its error are still open, so it stays.
  let importOnPage = $derived(!deleted && !readonly && !importing && (members.length === 0 || importActive));
  let predecessor = $derived(course?.predecessorId ? data?.courses.find((c) => c.id === course?.predecessorId) : undefined);
  let successors = $derived(data?.courses.filter((c) => c.predecessorId === courseId) ?? []);
  let hasYears = $derived(!!predecessor || successors.length > 0);
  let subtitle = $derived([course?.subject, course && courseYearsText(course), course?.grade && $t("courses.detail.grade", { grade: course.grade })].filter(Boolean).join(" · ") || undefined);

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
      if (!isStale()) loadError = errorText(err);
    }
  }

  const reload = () => load(courseId, false);

  async function act(work: () => Promise<void>) {
    busy = true;
    actionError = "";
    try {
      await work();
    } catch (err) {
      actionError = errorText(err);
    } finally {
      busy = false;
    }
  }

  const setArchived = (on: boolean) => act(async () => {
    if (!course) return;
    // An archived course has no import, so a list still open there would be lost.
    if (on && importActive && !(await askConfirm($t("lms.students.import.discardMessage"), { title: $t("lms.students.import.discardTitle"), confirmText: $t("lms.students.import.discard"), severity: "danger" }))) return;
    await courseRepository.update(course, (stored) => ({ ...stored, archivedAt: on ? new Date().toISOString() : null }), key());
    await reload();
    importActive = false;
  });

  const removeCourse = () => act(async () => {
    await courseRepository.delete(courseId, { group: newTrashGroup() });
    deleting = false;
    deleted = true;
    await tick();
    await goto("/courses");
  });

  async function importPlan(plan: ImportPlan, progress: ImportProgress) {
    savingImport = true;
    try {
      await applyCourseImport(courseId, plan, members, key(), progress);
    } finally {
      savingImport = false;
    }
  }

  /** The reload after a failed import: another failure must not replace the page and lose the list; the retry works from the import's own progress. */
  async function refreshRoster(): Promise<boolean> {
    const id = courseId;
    const isStale = guard.begin();
    try {
      const roster = await loadRoster(key());
      if (isStale() || id !== courseId) return false;
      data = roster;
      return true;
    } catch (err) {
      console.warn("Course not reloaded after a failed import", err);
      return false;
    }
  }
  async function onImported(result: { add: number; update: number }) {
    const fromDialog = importing;
    importing = false;
    await reload();
    imported = result;
    await tick();
    // The dialog gives the focus back to its button; the import on the page is gone with its own.
    if (!fromDialog) importedLine?.focus();
  }

  const addStudent = (row: StudentRecord) => addTypedStudent(courseId, row, members, key());

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });
</script>

<CoursePageFrame
  {courseId}
  {course}
  loading={data === null}
  {loadError}
  errorTitle={$t("courses.loadFailed")}
  fallbackTitle={$t("courses.title")}
  active="students"
  {subtitle}
  helpTopic="courses"
  onRetry={reload}
>
  {#snippet actions()}
    <Menu label={$t("courses.detail.more")} icon={actionIcons.more} align="end">
      <MenuItem icon={actionIcons.edit} disabled={menuLocked} onSelect={() => (editing = true)}>{$t("courses.detail.edit")}</MenuItem>
      <!-- A course over several school years ends with them (Oberstufe, issue #408): no next year to move into. -->
      {#if !readonly && course && courseSpan(course) === 1}<MenuItem icon={faForward} disabled={menuLocked} onSelect={() => (rolling = true)}>{$t("courses.detail.rollover")}</MenuItem>{/if}
      {#if readonly}
        <MenuItem icon={actionIcons.unarchive} disabled={menuLocked} onSelect={() => setArchived(false)}>{$t("courses.detail.unarchive")}</MenuItem>
      {:else}
        <MenuItem icon={actionIcons.archive} disabled={menuLocked} onSelect={() => setArchived(true)}>{$t("courses.detail.archive")}</MenuItem>
      {/if}
      <MenuItem icon={actionIcons.delete} danger disabled={menuLocked} onSelect={() => (deleting = true)}>{$t("courses.detail.delete")}</MenuItem>
    </Menu>
  {/snippet}
  {#snippet children(current)}
    {#if actionError}<Alert severity="danger" class="mb-4" onDismiss={() => (actionError = "")}>{actionError}</Alert>{/if}
    {#if current.notes}<p class="mt-0 mb-4 text-sm whitespace-pre-line text-muted">{current.notes}</p>{/if}

    {#if imported}
      <div bind:this={importedLine} tabindex="-1" class="mb-4 focus-landing">
        <Alert severity="success" onDismiss={() => (imported = null)}>{$t("lms.students.import.done", imported)}</Alert>
      </div>
    {/if}

    <!-- The students lead; exams and school years stand beside them only where the table keeps its width. -->
    <div class="grid min-w-0 grid-cols-1 items-start gap-4 {exams.length || hasYears ? '2xl:grid-cols-[minmax(0,1fr)_20rem]' : ''}">
      <Card variant="bordered" title={$t("courses.detail.students", { count: members.length })}>
        {#snippet actions()}
          {#if !readonly}
            {#if !importOnPage}<Button size="sm" variant="outlined" icon={faFileImport} onClick={() => ((imported = null), (importing = true))}>{$t("courses.detail.importList")}</Button>{/if}
            <Button size="sm" variant="outlined" icon={faUserPlus} onClick={() => (adding = true)}>{$t("courses.detail.addStudent")}</Button>
          {/if}
        {/snippet}
        {#if importOnPage}
          <section class="min-w-0 {members.length ? 'mb-4 border-b border-line pb-4' : ''}">
            <h4 class="m-0 mb-2 text-base font-semibold">{$t("lms.students.import.title")}</h4>
            <StudentImport {members} apply={importPlan} refresh={refreshRoster} bind:active={importActive} {onImported} />
          </section>
        {/if}
        {#if members.length || readonly}
          <CourseRoster course={current} {members} courses={data?.courses ?? []} enrolments={data?.enrolments ?? []} {readonly} onChanged={reload} />
        {/if}
      </Card>
      <div class="flex min-w-0 flex-col gap-4">
        {#if exams.length === 0}
          <p class="m-0 px-1 text-sm text-muted">{$t("courses.detail.noExams")}</p>
        {:else}
          <Card variant="bordered" title={$t("courses.detail.exams")}>
            <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {#each exams as exam (exam.id)}
                <li class="flex flex-wrap gap-x-2">
                  <a href={examHref(exam.id)} class="text-accent">{exam.title}</a>
                  <a href={studentsHref(exam.id)} class="text-muted">{$t("courses.detail.examStudents")}</a>
                </li>
              {/each}
            </ul>
          </Card>
        {/if}
        {#if hasYears}
          <Card variant="bordered" title={$t("courses.detail.years")}>
            <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {#if predecessor}<li>{$t("courses.detail.previous")}: <a href={courseHref(predecessor.id)} class="text-accent">{predecessor.title}</a> {courseYearsText(predecessor) ?? ""}</li>{/if}
              {#each successors as next (next.id)}<li>{$t("courses.detail.next")}: <a href={courseHref(next.id)} class="text-accent">{next.title}</a> {courseYearsText(next) ?? ""}</li>{/each}
            </ul>
          </Card>
        {/if}
      </div>
    </div>
  {/snippet}
</CoursePageFrame>

{#if editing && course}
  <CourseFormDialog {course} onSaved={() => ((editing = false), reload())} onClose={() => (editing = false)} />
{/if}
{#if adding}
  <StudentEditDialog students={[]} all={rows} hasSubmission={() => false} create={addStudent} onSaved={() => ((adding = false), reload())} onClose={() => (adding = false)} />
{/if}
{#if importing}
  <StudentImport {members} apply={importPlan} refresh={refreshRoster} {onImported} onClose={() => (importing = false)} />
{/if}
{#if rolling && course}
  <RolloverDialog {course} members={classOrder(members)} onDone={(next) => ((rolling = false), goto(courseHref(next.id)))} onClose={() => (rolling = false)} />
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
