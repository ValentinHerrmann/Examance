<script lang="ts">
  /** Creates a course or edits its title and details (issue #374): the title is stored plainly on the server and printed on exams; subject, school year, grade and notes are sealed and stored where the results live. */
  import { failureText } from "#lib/utils/errorText";
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, TextInput, Textarea, actionIcons } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { sessionStore } from "#lib/stores/session";
  import { courseSpan, schoolYearText } from "#lib/courses/rollover";

  interface Props {
    /** The course to edit; none creates one. */
    course?: CourseRecord | null;
    onSaved: (course: CourseRecord) => void;
    onClose: () => void;
  }

  let { course = null, onSaved, onClose }: Props = $props();

  // Local edit buffer, filled once from the course.
  const initial = untrack(() => course);
  let title = $state(initial?.title ?? "");
  let subject = $state(initial?.subject ?? "");
  let schoolYear = $state(initial?.schoolYear ?? schoolYearText());
  let grade = $state(initial?.grade ?? "");
  let notes = $state(initial?.notes ?? "");
  let busy = $state(false);
  let error = $state("");

  async function save() {
    busy = true;
    error = "";
    try {
      const key = get(sessionStore).sessionKey;
      const fields = {
        title: title.trim(),
        subject: subject.trim() || undefined,
        schoolYear: schoolYear.trim() || undefined,
        grade: grade.trim() || undefined,
        notes: notes.trim() || undefined,
      };
      if (course) {
        onSaved(await courseRepository.update(course, (stored) => ({ ...stored, ...fields }), key));
      } else {
        const next: CourseRecord = { id: crypto.randomUUID(), ...fields };
        await courseRepository.save(next, key, { isNew: true });
        onSaved(next);
      }
    } catch (err) {
      error = failureText($t("courses.form.failed"), err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={true} size="medium" title={course ? $t("courses.form.editTitle") : $t("courses.form.createTitle")} onClose={busy ? undefined : onClose} {error}>
  <div class="flex min-w-0 flex-col gap-3">
    <Field label={$t("courses.fields.title")} hint={$t("courses.fields.titleHint")} required>
      {#snippet children({ id })}<TextInput {id} bind:value={title} maxlength={100} disabled={busy} />{/snippet}
    </Field>
    <div class="grid min-w-0 grid-cols-1 gap-3 @md:grid-cols-3">
      <Field label={$t("courses.fields.subject")}>
        {#snippet children({ id })}<TextInput {id} bind:value={subject} disabled={busy} />{/snippet}
      </Field>
      <Field label={$t("courses.fields.schoolYear")} hint={initial && courseSpan(initial) > 1 ? $t("courses.fields.schoolYearFirst") : undefined}>
        {#snippet children({ id })}<TextInput {id} bind:value={schoolYear} placeholder="2026/27" disabled={busy} />{/snippet}
      </Field>
      <Field label={$t("courses.fields.grade")}>
        {#snippet children({ id })}<TextInput {id} bind:value={grade} disabled={busy} />{/snippet}
      </Field>
    </div>
    <Field label={$t("courses.fields.notes")}>
      {#snippet children({ id })}<Textarea {id} rows={3} bind:value={notes} disabled={busy} />{/snippet}
    </Field>
    <p class="m-0 text-sm text-muted">{$t("courses.form.privacy")}</p>
  </div>

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" icon={actionIcons.remove} disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button icon={course ? actionIcons.edit : actionIcons.add} loading={busy} disabled={busy || !title.trim()} onClick={save}>
      {course ? $t("common.save") : $t("courses.form.create")}
    </Button>
  {/snippet}
</Modal>
