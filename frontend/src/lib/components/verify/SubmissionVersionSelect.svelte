<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  // The submission's exam version on the verify item (issues #339, #348): the scan decided it; the teacher can change it, which re-reads the MC answers with that version's layout.
  import { get } from "svelte/store";
  import { sessionStore } from "#lib/stores/session";
  import { askConfirm } from "#lib/stores/appDialogs";
  import { t, translate } from "#lib/i18n";
  import { Select } from "#lib/components/ui";
  import { findVersion, hasSeveralVersions, versionIdOf, versionsOf } from "#lib/exam/versions";
  import { changeSubmissionVersion, VersionRereadFailed } from "#lib/grading/mcRerun";
  import type { ExamRecord } from "#lib/db/schema";

  interface Props {
    examId: string;
    submissionId: string;
    /** The submission's stored version id; absent = the default version. */
    versionId?: string;
    exam: Pick<ExamRecord, "id" | "versions"> | null | undefined;
    /** After the change was saved and re-read. */
    onChanged: () => void;
  }

  let { examId, submissionId, versionId, exam, onChanged }: Props = $props();

  let busy = $state(false);
  let error = $state("");
  let current = $derived(exam ? versionIdOf({ versionId }, exam) : "");

  async function change(e: Event & { currentTarget: HTMLSelectElement }) {
    // The event's currentTarget is gone after the first await.
    const select = e.currentTarget;
    const next = select.value;
    const key = get(sessionStore).sessionKey;
    if (!exam || !key || next === current) return;
    if (!(await askConfirm(translate("versions.scan.changeConfirm", { label: findVersion(exam, next).label })))) {
      select.value = current;
      return;
    }
    busy = true;
    error = "";
    try {
      await changeSubmissionVersion(examId, submissionId, next, key);
      onChanged();
    } catch (err) {
      console.error("Changing the submission's version failed:", err);
      let message = errorText(err);
      if (err instanceof VersionRereadFailed) message = translate("versions.scan.rereadFailed");
      error = translate("versions.scan.changeFailed", { message });
      select.value = current;
    } finally {
      busy = false;
    }
  }
</script>

{#if exam && hasSeveralVersions(exam)}
  <span class="flex min-w-0 flex-wrap items-center gap-2">
    <Select size="sm" class="w-auto" value={current} disabled={busy} aria-label={$t("versions.scan.changeLabel")} title={$t("versions.scan.changeHint")} onchange={change}>
      {#each versionsOf(exam) as version (version.id)}
        <option value={version.id}>{$t("versions.badge", { label: version.label })}</option>
      {/each}
    </Select>
    {#if busy}<span class="text-xs text-muted">{$t("versions.scan.changing")}</span>{/if}
    {#if error}<span class="text-xs text-danger-fg">{error}</span>{/if}
  </span>
{/if}
