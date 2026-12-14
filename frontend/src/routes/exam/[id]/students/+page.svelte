<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import { moduleEnabled, moduleOn } from "#lib/modules/modules";
  /** The exam's students (issue #209): the one place for names, Mebis/Artemis IDs and e-mail addresses; QR printing and sharing only read them. A course-linked exam takes its list from the course and keeps changes made here for itself (issue #374). */
  import { goto } from "$app/navigation";
  import { contentHref } from "#lib/utils/links";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, PageShell, Spinner } from "#lib/components/ui";
  import StudentEditDialog from "#lib/components/students/StudentEditDialog.svelte";
  import ExamTimerDialog from "#lib/components/exam/ExamTimerDialog.svelte";
  import CreateRetakeDialog from "#lib/components/students/CreateRetakeDialog.svelte";
  import AssignVersionsDialog from "#lib/components/students/AssignVersionsDialog.svelte";
  import { hasSeveralVersions, nextRetakeLabel } from "#lib/exam/versions";
  import { faLayerGroup, faRotate, faStopwatch } from "@fortawesome/free-solid-svg-icons";
  import ExamCoursePanel from "#lib/components/courses/ExamCoursePanel.svelte";
  import ExamSyncDialog from "#lib/components/courses/ExamSyncDialog.svelte";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import RosterManager from "#lib/components/manual-grading/RosterManager.svelte";
  import { numberStudents } from "#lib/students/classList";
  import type { CourseRecord, ExamRecord, StudentRecord, SubmissionRecord } from "#lib/db/schema";
  import { examRepository } from "#lib/repositories/examRepository";
  import { courseLinkFields } from "#lib/courses/courseExamFields";
  import { loadRoster, membersOf, type CourseMember } from "#lib/courses/courseRoster";
  import { resetOverrides } from "#lib/courses/examSync";
  import type { SyncField } from "#lib/courses/examOverrides";
  import { examBaseMinutes } from "#lib/students/timeExtension";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";

  let examId = $derived(page.params.id ?? "");
  let students = $state.raw<StudentRecord[]>([]);
  let submissions = $state.raw<SubmissionRecord[]>([]);
  // Only for the working time: a missing exam record leaves the hint and the timer export out.
  let exam = $state.raw<ExamRecord | null>(null);
  let shareWithoutDuration = $derived(!!exam && !examBaseMinutes(exam) && students.some((st) => st.timeExtension?.unit === "%"));
  let loading = $state(true);
  let error = $state("");
  let adding = $state(false);
  let resetError = $state("");
  let examError = $state("");
  // The linked course's members, loaded on the first ↺ and kept until a sync or another course.
  let courseMembers: CourseMember[] | null = null;
  // The linked course's take-over or sync (issue #374); opens by itself on an empty list or with `?sync=1`.
  let syncing = $state(false);
  const hasSubmission = (st: StudentRecord) => submissions.some((sub) => sub.pseudonymHmac === st.pseudonymHmac);
  let timer: ReturnType<typeof ExamTimerDialog> | undefined = $state();
  let retake: ReturnType<typeof CreateRetakeDialog> | undefined = $state();
  let assign: ReturnType<typeof AssignVersionsDialog> | undefined = $state();

  async function load() {
    const key = get(sessionStore).sessionKey;
    try {
      const [nextStudents, nextSubmissions, nextExam] = await Promise.all([
        studentRepository.getByExamId(examId, key),
        submissionRepository.getByExamId(examId, key),
        // The list still shows without the exam; its course and version actions then say why they are off.
        examRepository.getById(examId, key).then(
          (found) => ({ found, failure: "" }),
          (err: unknown) => ({ found: undefined, failure: translate("exam.page.examLoadFailed", { message: errorText(err) }) }),
        ),
      ]);
      exam = nextExam.found ?? null;
      examError = nextExam.failure;
      students = numberStudents(nextStudents).map((n) => n.student);
      submissions = nextSubmissions;
      error = "";
    } catch (err) {
      error = `${$t("lms.students.loadFailed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      loading = false;
    }
  }

  /** Links the exam to a course, fills what the course knows into its details and offers the take-over. */
  async function linkCourse(course: CourseRecord) {
    if (!exam) return;
    const fields = courseLinkFields(course, exam.klasse);
    await examRepository.saveCourseLink(exam.id, course.id, fields);
    exam = { ...exam, ...fields, courseId: course.id };
    courseMembers = null;
    syncing = true;
  }

  /** The ↺ beside an exam-only value: the course's current value again, and the field follows the course from now on. */
  async function resetOverride(row: StudentRecord, fields: SyncField[]) {
    const key = get(sessionStore).sessionKey;
    resetError = "";
    try {
      if (exam?.courseId) courseMembers ??= membersOf(exam.courseId, await loadRoster(key));
      const member = courseMembers?.find((m) => m.student.id === row.rosterStudentId);
      await studentRepository.save(resetOverrides(row, member, fields), key);
      await load();
    } catch (err) {
      resetError = `${$t("courses.roster.failed")} ${err instanceof Error ? err.message : ""}`.trim();
    }
  }

  onMount(async () => {
    await awaitSessionReady();
    if (!get(isUnlocked)) {
      await goto("/unlock");
      return;
    }
    await load();
    // A linked exam without students offers the take-over at once (preview first, nothing written unasked).
    if (exam?.courseId && moduleEnabled("courses") && (page.url.searchParams.get("sync") === "1" || (!error && students.length === 0))) syncing = true;
  });
</script>

<PageShell width="fluid">
  <div class="flex min-w-0 flex-col gap-4 xl:gap-6">
    <ExamPageHeader {examId} step="students" title={$t("exam.sidebar.students")} hint={$t("lms.students.intro")} />

    {#if error}
      <Alert severity="danger">{error}</Alert>
    {:else if loading}
      <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.share.loading")}</div>
    {:else}
      <!-- One strip for what belongs to the whole exam: its course (students come from it, issue #374) and the exam tools. -->
      <div class="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-xl border border-line bg-surface-raised p-3">
        {#if $moduleOn("courses")}
          <ExamCoursePanel courseId={exam?.courseId} hasStudents={students.length > 0} disabled={!exam} onSync={() => (syncing = true)} onLink={linkCourse} />
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          {#if $moduleOn("exam_timer")}
            <Button size="sm" variant="outlined" severity="secondary" icon={faStopwatch} disabled={!exam} onClick={() => exam && timer?.open(exam)}>{$t("export.timer.action")}</Button>
          {/if}
          {#if exam && hasSeveralVersions(exam)}
            <Button size="sm" variant="outlined" severity="secondary" icon={faLayerGroup} disabled={!students.length} onClick={() => exam && assign?.open(exam, students)}>{$t("versions.assign.action")}</Button>
          {/if}
          <Button size="sm" variant="outlined" severity="secondary" icon={faRotate} disabled={!exam || !nextRetakeLabel(exam)} onClick={() => exam && retake?.open(exam, students)}>{$t("versions.print.retake.action")}</Button>
        </div>
      </div>
      {#if examError}<Alert severity="warning">{examError}</Alert>{/if}
      {#if resetError}<Alert severity="danger" onDismiss={() => (resetError = "")}>{resetError}</Alert>{/if}
      {#if shareWithoutDuration}<Alert severity="warning">{$t("lms.students.extensionNoDuration")}</Alert>{/if}
      <RosterManager {examId} {students} {submissions} listMode {exam} onRosterChanged={load} onAdd={() => (adding = true)} onResetOverride={resetOverride} />
    {/if}
  </div>
</PageShell>

<ExamTimerDialog bind:this={timer} />
<CreateRetakeDialog bind:this={retake} onDone={(version) => goto(`${contentHref(examId)}?v=${encodeURIComponent(version.label)}`)} />
<AssignVersionsDialog bind:this={assign} onDone={load} />

{#if adding}
  <StudentEditDialog
    students={[]}
    all={students}
    {hasSubmission}
    createIn={examId}
    {exam}
    onSaved={() => {
      adding = false;
      void load();
    }}
    onClose={() => (adding = false)}
  />
{/if}

{#if syncing && exam?.courseId}
  <ExamSyncDialog
    {examId}
    courseId={exam.courseId}
    {students}
    examCreatedAt={exam.createdAt}
    {hasSubmission}
    onDone={() => {
      syncing = false;
      courseMembers = null;
      void load();
    }}
    onClose={() => (syncing = false)}
  />
{/if}
