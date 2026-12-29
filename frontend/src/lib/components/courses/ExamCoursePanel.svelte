<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** The course group of an exam's Students page (issue #374): the linked course with the sync, or, without one, the course to pick or create, since an exam takes its students from a course. Changes made on the page stay with this exam. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, actionIcons } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import CourseFormDialog from "./CourseFormDialog.svelte";
  import CoursePicker from "./CoursePicker.svelte";
  import type { CourseRecord } from "#lib/db/schema";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { sessionStore } from "#lib/stores/session";
  import { courseHref } from "#lib/utils/links";

  interface Props {
    courseId: string | null | undefined;
    /** The exam already has students: sync instead of take over. */
    hasStudents: boolean;
    disabled?: boolean;
    onSync: () => void;
    /** Links the exam to a picked or new course. */
    onLink: (course: CourseRecord) => Promise<void>;
  }

  let { courseId, hasStudents, disabled = false, onSync, onLink }: Props = $props();

  let title = $state("");
  let creating = $state(false);
  let busy = $state(false);
  let error = $state("");

  onMount(async () => {
    if (!courseId) return;
    try {
      title = (await courseRepository.getAll(get(sessionStore).sessionKey)).find((c) => c.id === courseId)?.title ?? "";
    } catch {
      title = "";
    }
  });

  let picker: ReturnType<typeof CoursePicker> | undefined = $state();
  /** Sends the teacher to the course selection, from the empty student list. */
  export function focusPicker() {
    picker?.focus();
  }

  async function link(course: CourseRecord | null) {
    if (!course) return;
    busy = true;
    error = "";
    try {
      await onLink(course);
      title = course.title;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<div class="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2">
  {#if courseId}
    <span class="text-sm text-muted">{$t("courses.examPanel.title")}</span>
    <a href={courseHref(courseId)} class="font-semibold text-accent">{title || $t("courses.picker.open")}</a>
    <Button size="sm" variant="outlined" icon={faArrowsRotate} {disabled} onClick={onSync}>{hasStudents ? $t("courses.sync.button") : $t("courses.sync.takeOver")}</Button>
    <InfoTip text={$t("courses.examPanel.body")} topic="courses" />
  {:else}
    <span class="text-sm font-semibold">{$t("courses.examPanel.none")}</span>
    <CoursePicker bind:this={picker} compact emphasize class="min-w-48" value="" disabled={busy || disabled} onChange={link} />
    <Button size="sm" variant="outlined" icon={actionIcons.add} disabled={busy || disabled} onClick={() => (creating = true)}>{$t("courses.newCourse")}</Button>
    <InfoTip text={$t("courses.examPanel.noneHint")} topic="courses" />
    {#if error}<p class="m-0 w-full text-sm text-danger-fg" role="alert">{error}</p>{/if}
  {/if}
</div>

{#if creating}
  <CourseFormDialog onSaved={(course) => ((creating = false), link(course))} onClose={() => (creating = false)} />
{/if}
