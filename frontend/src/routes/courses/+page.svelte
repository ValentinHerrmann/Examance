<script lang="ts">
  /** The teacher's courses (issue #374): active and archived ones, a new course, and the reminder to delete students who left long ago. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faChalkboardUser, faUserClock } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, CollapsibleSection, ConfirmDialog, EmptyState, PageHeader, PageShell, Spinner, actionIcons } from "#lib/components/ui";
  import { sectionOpenState, setSectionOpen } from "#lib/stores/listSections";
  import { schoolYearLabel, sectionBySchoolYear, type ListSection } from "#lib/utils/listSections";
  import CourseCard from "#lib/components/courses/CourseCard.svelte";
  import CourseFormDialog from "#lib/components/courses/CourseFormDialog.svelte";
  import type { CourseRecord } from "#lib/db/schema";
  import { deleteStudents, isActive, loadRoster, today, type RosterData } from "#lib/courses/courseRoster";
  import { courseOpenSets, type OpenSet } from "#lib/gradebook/openSets";
  import { gradeEntryRepository, gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { formerStudents } from "#lib/courses/retentionReminder";
  import { courseSectionYear } from "#lib/courses/rollover";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { compareText } from "#lib/utils/listSort";
  import { courseHref } from "#lib/utils/links";
  import { formatStudentName } from "#lib/utils/studentQr";
  import { goto } from "$app/navigation";

  let data = $state.raw<RosterData | null>(null);
  let openSets = $state.raw<Map<string, OpenSet[]>>(new Map());
  let loadError = $state("");
  let creating = $state(false);
  let reviewFormer = $state(false);
  let busy = $state(false);
  let actionError = $state("");

  async function refresh() {
    loadError = "";
    const key = get(sessionStore).sessionKey;
    try {
      data = await loadRoster(key);
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
      return;
    }
    void loadOpenSets(data, key);
  }

  /** The cards' unfinished grade sets; a failed read only leaves the lists out. */
  async function loadOpenSets(roster: RosterData, key: CryptoKey | null) {
    try {
      const [items, entries] = await Promise.all([gradeItemRepository.getAll(key), gradeEntryRepository.getAll(key)]);
      if (data === roster) openSets = courseOpenSets(roster, items, entries, today());
    } catch (err) {
      console.warn("Courses: grades could not be read", err);
    }
  }

  onMount(async () => {
    await awaitSessionReady();
    await refresh();
  });

  // School-year sections like the exam list (issue #252); inside a section by title.
  let sections = $derived(data ? sectionBySchoolYear([...data.courses].sort((a, b) => compareText(a.title, b.title)), (c) => courseSectionYear(c), (c) => !!c.archivedAt) : []);
  const openKey = (section: ListSection<CourseRecord>) => `courses:${section.key}`;
  const isOpen = (section: ListSection<CourseRecord>) => $sectionOpenState[openKey(section)] ?? section.defaultOpen;
  function sectionTitle(section: ListSection<CourseRecord>): string {
    if (section.kind === "year") return $t("common.listSections.schoolYear", { year: schoolYearLabel(section.year!) });
    return section.kind === "archive" ? $t("common.listSections.archive") : $t("courses.noSchoolYear");
  }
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
      if (!(await deleteStudents(former, get(sessionStore).sessionKey))) actionError = $t("courses.roster.seatsLeft");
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


<PageShell width="fluid">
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
      <div class="flex min-w-0 flex-col gap-4 xl:gap-6">
        {#each sections as section (section.key)}
          <CollapsibleSection title={sectionTitle(section)} count={section.items.length} open={isOpen(section)} onToggle={(open) => setSectionOpen(openKey(section), open)}>
            <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {#each section.items as course (course.id)}<CourseCard {course} {...counts(course)} open={openSets.get(course.id)} />{/each}
            </div>
          </CollapsibleSection>
        {/each}
      </div>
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
