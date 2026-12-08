<script lang="ts">
  /** One student's history across courses and years (issue #374): the courses with their dates, and the exams their rows were taken over into. Skill charts come with the grading system (issue #375). */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert, Button, Modal, Spinner, actionIcons } from "#lib/components/ui";
  import type { CourseRecord, EnrolmentRecord, ExamRecord, RosterStudentRecord } from "#lib/db/schema";
  import { courseYearsText } from "#lib/courses/rollover";
  import { examRepository } from "#lib/repositories/examRepository";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { sessionStore } from "#lib/stores/session";
  import { examHref, courseHref } from "#lib/utils/links";
  import { fmt } from "#lib/utils/format";
  import { compareText } from "#lib/utils/listSort";
  import { formatStudentName } from "#lib/utils/studentQr";
  import { exportRosterStudent } from "#lib/gdpr/rosterSubject";
  import { downloadBlob } from "#lib/utils/download";
  import { slug } from "#lib/export/zip";

  interface Props {
    student: RosterStudentRecord;
    courses: readonly CourseRecord[];
    enrolments: readonly EnrolmentRecord[];
    onClose: () => void;
  }

  let { student, courses, enrolments, onClose }: Props = $props();

  let exams = $state.raw<ExamRecord[] | null>(null);
  let error = $state("");
  let exporting = $state(false);

  let memberships = $derived(
    enrolments
      .filter((e) => e.studentId === student.id)
      .flatMap((e) => {
        const course = courses.find((c) => c.id === e.courseId);
        return course ? [{ course, enrolment: e }] : [];
      })
      .sort((a, b) => compareText(b.course.schoolYear ?? "", a.course.schoolYear ?? ""))
  );

  onMount(async () => {
    try {
      const key = get(sessionStore).sessionKey;
      const rows = await studentRepository.getAll(key);
      const ids = new Set(rows.filter((r) => r.rosterStudentId === student.id).map((r) => r.examId));
      exams = (await examRepository.getAll(key)).filter((e) => ids.has(e.id)).sort((a, b) => compareText(b.createdAt ?? "", a.createdAt ?? ""));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  });

  async function exportData() {
    exporting = true;
    try {
      const data = await exportRosterStudent(student.id);
      downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `${slug(formatStudentName(student.studentName), "student")}_courses.json`);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      exporting = false;
    }
  }
</script>

<Modal open={true} size="medium" title={$t("courses.history.title", { name: formatStudentName(student.studentName) })} {onClose}>
  <div class="flex min-w-0 flex-col gap-4">
    <section class="flex flex-col gap-1">
      <h3 class="m-0 text-sm font-semibold">{$t("courses.history.courses")}</h3>
      <ul class="m-0 list-none p-0 text-sm">
        {#each memberships as { course, enrolment } (enrolment.id)}
          <li class="flex flex-wrap gap-x-2">
            <a href={courseHref(course.id)} class="text-accent">{course.title}</a>
            {#if course.schoolYear}<span class="text-muted">{courseYearsText(course)}</span>{/if}
            {#if enrolment.leftOn}<span class="text-muted">{$t("courses.roster.leftOn", { date: $fmt.date(enrolment.leftOn) })}</span>{/if}
          </li>
        {/each}
      </ul>
    </section>
    <section class="flex flex-col gap-1">
      <h3 class="m-0 text-sm font-semibold">{$t("courses.history.exams")}</h3>
      {#if error}
        <Alert severity="danger">{error}</Alert>
      {:else if exams === null}
        <Spinner />
      {:else if exams.length === 0}
        <p class="m-0 text-sm text-muted">{$t("courses.history.noExams")}</p>
      {:else}
        <ul class="m-0 list-none p-0 text-sm">
          {#each exams as exam (exam.id)}
            <li><a href={examHref(exam.id)} class="text-accent">{exam.title}</a>{#if exam.datum}<span class="ml-2 text-muted">{exam.datum}</span>{/if}</li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" icon={actionIcons.download} loading={exporting} disabled={exporting} onClick={exportData}>{$t("courses.history.export")}</Button>
  {/snippet}
</Modal>
