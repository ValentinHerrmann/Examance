<script lang="ts">
  /** The teacher's courses (issue #374): active and archived ones, a new course, and the reminder to delete students who left long ago. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faChalkboardUser, faUserClock } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, Card, CollapsibleSection, ConfirmDialog, EmptyState, PageHeader, PageShell, Spinner, actionIcons } from "#lib/components/ui";
  import CourseFormDialog from "#lib/components/courses/CourseFormDialog.svelte";
  import type { CourseRecord } from "#lib/db/schema";
  import { deleteStudents, isActive, loadRoster, type RosterData } from "#lib/courses/courseRoster";
  import { formerStudents } from "#lib/courses/retentionReminder";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { compareText } from "#lib/utils/listSort";
  import { courseHref } from "#lib/utils/links";
  import { formatStudentName } from "#lib/utils/studentQr";
  import { goto } from "$app/navigation";

  let data = $state.raw<RosterData | null>(null);
  let loadError = $state("");
  let creating = $state(false);
  let showArchived = $state(false);
  let reviewFormer = $state(false);
  let busy = $state(false);
  let actionError = $state("");

  async function refresh() {
    loadError = "";
    try {
      data = await loadRoster(get(sessionStore).sessionKey);
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }

  onMount(async () => {
    await awaitSessionReady();
    await refresh();
  });

  const sortCourses = (list: CourseRecord[]) => [...list].sort((a, b) => compareText(b.schoolYear ?? "", a.schoolYear ?? "") || compareText(a.title, b.title));
  let active = $derived(data ? sortCourses(data.courses.filter((c) => !c.archivedAt)) : []);
  let archived = $derived(data ? sortCourses(data.courses.filter((c) => !!c.archivedAt)) : []);
  let former = $derived(data ? formerStudents(data.students, data.enrolments, data.courses, $capabilitiesStore?.rosterReminderMonths) : []);
  let months = $derived($capabilitiesStore?.rosterReminderMonths ?? 24);

  function counts(course: CourseRecord) {
    const list = data?.enrolments.filter((e) => e.courseId === course.id) ?? [];
    return { active: list.filter((e) => isActive(e)).length, left: list.filter((e) => !isActive(e)).length };
  }

  async function deleteFormer() {
    busy = true;
    actionError = "";
    try {
      await deleteStudents(former);
      reviewFormer = false;
      await refresh();
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <title>{$t("courses.title")} — Examance</title>
</svelte:head>

{#snippet courseCard(course: CourseRecord)}
  {@const n = counts(course)}
  <a href={courseHref(course.id)} class="block rounded-xl no-underline focus-visible:outline-2">
    <Card class="h-full transition-colors hover:border-accent">
      <div class="flex min-w-0 flex-col gap-1">
        <span class="truncate text-base font-semibold text-fg">{course.title}</span>
        <span class="text-sm text-muted">{[course.subject, course.schoolYear].filter(Boolean).join(" · ") || " "}</span>
        <div class="flex flex-wrap gap-1">
          <Badge severity="info" size="xs">{$t("courses.studentsCount", { count: n.active })}</Badge>
          {#if n.left}<Badge severity="secondary" size="xs">{$t("courses.leftCount", { count: n.left })}</Badge>{/if}
        </div>
      </div>
    </Card>
  </a>
{/snippet}

<PageShell width="wide">
  <PageHeader level="h1" title={$t("courses.title")} subtitle={$t("courses.subtitle")} helpTopic="courses">
    {#snippet actions()}
      <Button icon={actionIcons.add} onClick={() => (creating = true)} disabled={!data}>{$t("courses.newCourse")}</Button>
    {/snippet}
  </PageHeader>

  {#if loadError}
    <Alert severity="danger" title={$t("courses.loadFailed")} class="mb-4">
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={refresh}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if data === null}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else}
    {#if former.length}
      <Alert severity="info" title={$t("courses.reminder.title")} class="mb-4">
        <p class="m-0">{$t("courses.reminder.body", { count: former.length, months })}</p>
        {#snippet actions()}<Button size="sm" variant="outlined" icon={faUserClock} onClick={() => (reviewFormer = true)}>{$t("courses.reminder.review")}</Button>{/snippet}
      </Alert>
    {/if}
    {#if data.courses.length === 0}
      <EmptyState icon={faChalkboardUser} title={$t("courses.emptyTitle")} description={$t("courses.emptyBody")}>
        {#snippet actions()}<Button icon={actionIcons.add} onClick={() => (creating = true)}>{$t("courses.newCourse")}</Button>{/snippet}
      </EmptyState>
    {:else}
      <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {#each active as course (course.id)}{@render courseCard(course)}{/each}
      </div>
      {#if archived.length}
        <div class="mt-6">
          <CollapsibleSection title={$t("courses.archived")} count={archived.length} open={showArchived} onToggle={(open) => (showArchived = open)}>
            <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {#each archived as course (course.id)}{@render courseCard(course)}{/each}
            </div>
          </CollapsibleSection>
        </div>
      {/if}
    {/if}
  {/if}
</PageShell>

{#if creating}
  <CourseFormDialog onSaved={(course) => ((creating = false), goto(courseHref(course.id)))} onClose={() => (creating = false)} />
{/if}

<ConfirmDialog
  open={reviewFormer}
  title={$t("courses.reminder.confirmTitle", { count: former.length })}
  confirmText={$t("courses.reminder.confirm", { count: former.length })}
  cancelText={$t("courses.reminder.keep")}
  severity="danger"
  {busy}
  error={actionError}
  onConfirm={deleteFormer}
  onCancel={() => (reviewFormer = false)}
>
  <p class="mt-0">{$t("courses.reminder.confirmMessage", { months })}</p>
  <ul class="m-0 max-h-48 overflow-auto pl-5 text-sm">
    {#each former as s (s.id)}<li>{formatStudentName(s.studentName)}</li>{/each}
  </ul>
</ConfirmDialog>
