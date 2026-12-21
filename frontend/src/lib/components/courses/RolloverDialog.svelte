<script lang="ts">
  /** Takes a course into the next school year (issue #374): a new course with the ticked students in their order; the old course is archived only when ticked, and every student keeps their history. */
  import { failureText } from "#lib/utils/errorText";
  import { onMount, untrack } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Button, Checkbox, Field, Modal, TableScroller, TextInput } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { isActive, type CourseMember } from "#lib/courses/courseRoster";
  import { applyRollover, continueRollover, newRolloverProgress, nextSchoolYear, nextTitle, rolloverDefaults, rolloverSuccessor } from "#lib/courses/rollover";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { sessionStore } from "#lib/stores/session";
  import { Selection } from "#lib/utils/selection.svelte";
  import { formatStudentName } from "#lib/utils/studentQr";
  import { faForward } from "@fortawesome/free-solid-svg-icons";

  interface Props {
    course: CourseRecord;
    /** In the course order. */
    members: readonly CourseMember[];
    onDone: (next: CourseRecord) => void;
    onClose: () => void;
  }

  let { course, members, onDone, onClose }: Props = $props();

  const start = untrack(() => ({ course, members }));
  let title = $state(nextTitle(start.course.title));
  let schoolYear = $state(nextSchoolYear(start.course.schoolYear));
  // The old course stays active unless the teacher ticks archiving (its exams may still be graded).
  let archiveOld = $state(false);
  const picked = new Selection();
  picked.set(rolloverDefaults(start.members));
  let busy = $state(false);
  let error = $state("");
  // Kept across retries: a retry finishes the course the failed run created (#468).
  let progress = newRolloverProgress();
  /** The new course is stored, so its name, year and students are fixed. */
  let resuming = $state(false);
  /** A running follow-up course from an earlier run (cancelled or reloaded half-way), offered to continue. */
  let successor = $state<CourseRecord | undefined>();

  onMount(async () => {
    try {
      successor = rolloverSuccessor(await courseRepository.getAll(get(sessionStore).sessionKey), start.course);
    } catch {
      // Not offered: the teacher can still create a new course.
    }
  });

  function continueSuccessor() {
    if (!successor) return;
    progress = continueRollover(successor);
    title = successor.title;
    schoolYear = successor.schoolYear ?? "";
    resuming = true;
    successor = undefined;
  }

  const memberLabel = (m: CourseMember) => {
    const name = formatStudentName(m.student.studentName);
    return isActive(m.enrolment) ? name : `${name} (${$t("courses.roster.left")})`;
  };

  async function run() {
    busy = true;
    error = "";
    try {
      const studentIds = members.filter((m) => picked.has(m.student.id)).map((m) => m.student.id);
      onDone(await applyRollover(course, members, { title, schoolYear, studentIds, archiveOld }, get(sessionStore).sessionKey, progress));
    } catch (err) {
      resuming = progress.stored;
      error = failureText($t("courses.rollover.failed"), err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={true} size="medium" title={$t("courses.rollover.title")} onClose={busy ? undefined : onClose} {error}>
  <div class="flex min-w-0 flex-col gap-3">
    <p class="m-0 text-sm text-muted">{$t("courses.rollover.intro")}</p>
    {#if resuming}<p class="m-0 text-sm">{$t("courses.rollover.resumeHint")}</p>
    {:else if successor}
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <p class="m-0">{$t("courses.rollover.successorHint", { title: successor.title })}</p>
        <Button variant="outlined" disabled={busy} onClick={continueSuccessor}>{$t("courses.rollover.continueSuccessor")}</Button>
      </div>
    {/if}
    <div class="grid min-w-0 grid-cols-1 gap-3 @md:grid-cols-2">
      <Field label={$t("courses.rollover.newTitle")} required>
        {#snippet children({ id })}<TextInput {id} bind:value={title} maxlength={100} disabled={busy || resuming} />{/snippet}
      </Field>
      <Field label={$t("courses.fields.schoolYear")}>
        {#snippet children({ id })}<TextInput {id} bind:value={schoolYear} disabled={busy || resuming} />{/snippet}
      </Field>
    </div>
    <p class="m-0 text-sm font-semibold">{$t("courses.rollover.students", { count: picked.size, total: members.length })}</p>
    <TableScroller maxHeight="max-h-72">
      <ul class="m-0 flex list-none flex-col gap-1 p-0">
        {#each members as m (m.student.id)}
          <li class={isActive(m.enrolment) ? "" : "text-muted"}>
            <Checkbox checked={picked.has(m.student.id)} onChange={(on) => picked.toggle(m.student.id, on)} disabled={busy || resuming}
              label={memberLabel(m)} />
          </li>
        {/each}
      </ul>
    </TableScroller>
    <Checkbox bind:checked={archiveOld} label={$t("courses.rollover.archiveOld")} disabled={busy} />
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button icon={faForward} loading={busy} disabled={busy || !title.trim()} onClick={run}>{$t(resuming ? "courses.rollover.resume" : "courses.rollover.confirm")}</Button>
  {/snippet}
</Modal>
