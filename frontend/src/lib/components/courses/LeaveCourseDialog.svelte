<script lang="ts">
  /** Marks students as left (drop-out, change of school, issue #374): they stay in the course greyed out, keep their past exams and are skipped by new exams and syncs. */
  import { failureText } from "#lib/utils/errorText";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, TextInput, actionIcons } from "#lib/components/ui";
  import { setLeft, today, type CourseMember } from "#lib/courses/courseRoster";
  import { sessionStore } from "#lib/stores/session";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    members: readonly CourseMember[];
    onSaved: () => void;
    onClose: () => void;
  }

  let { members, onSaved, onClose }: Props = $props();

  let leftOn = $state(today());
  let note = $state("");
  let busy = $state(false);
  let error = $state("");

  async function save() {
    busy = true;
    error = "";
    try {
      await setLeft(members, leftOn, note, get(sessionStore).sessionKey);
      onSaved();
    } catch (err) {
      error = failureText($t("courses.leave.failed"), err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={true} size="small" title={$t("courses.leave.title", { count: members.length })} onClose={busy ? undefined : onClose} {error}>
  <div class="flex min-w-0 flex-col gap-3">
    <p class="m-0 text-sm">{members.map((m) => formatStudentName(m.student.studentName)).join(", ")}</p>
    <p class="m-0 text-sm text-muted">{$t("courses.leave.hint")}</p>
    <Field label={$t("courses.leave.date")} required>
      {#snippet children({ id })}<TextInput {id} type="date" bind:value={leftOn} disabled={busy} />{/snippet}
    </Field>
    <Field label={$t("courses.leave.note")}>
      {#snippet children({ id })}<TextInput {id} bind:value={note} placeholder={$t("courses.leave.notePlaceholder")} disabled={busy} />{/snippet}
    </Field>
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" icon={actionIcons.remove} disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={busy || !leftOn} onClick={save}>{$t("courses.leave.confirm")}</Button>
  {/snippet}
</Modal>
