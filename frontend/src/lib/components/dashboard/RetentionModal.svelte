<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import { get } from "svelte/store";
  import type { ExamRecord } from '#lib/db/schema';
  import type { RetentionCheckResult } from '#lib/gdpr/retention';
  import { saveExamEncrypted } from '#lib/db/dbEncryption';
  import { defaultRetentionUntil } from '#lib/exam/retention';
  import { retentionWindow } from '#lib/stores/capabilities';
  import { sessionStore } from '#lib/stores/session';
  import { t, translate } from "#lib/i18n";
  import { Modal, Button } from "#lib/components/ui";

  interface Props {
    expiredExam: { exam: ExamRecord; check: RetentionCheckResult };
    /** Called after the new retention date was saved. */
    onExtended: () => void;
    /** Hands the exam to the exam list's delete dialog (server delete, trash), never a local-only wipe (#449). */
    onDelete: (exam: ExamRecord) => void;
  }

  let { expiredExam, onExtended, onDelete }: Props = $props();

  let busy = $state(false);
  let error = $state("");

  async function extend() {
    busy = true;
    error = "";
    const retentionUntil = defaultRetentionUntil(Date.now(), retentionWindow());
    try {
      // A copy: the list's record stays untouched if the save fails.
      await saveExamEncrypted({ ...expiredExam.exam, retentionUntil }, get(sessionStore).sessionKey);
      onExtended();
    } catch (err) {
      error = translate("dashboard.retentionModal.extendFailed", { message: errorText(err) });
    } finally {
      busy = false;
    }
  }
</script>

<Modal
  open={true}
  size="small"
  title={$t("dashboard.retentionModal.title")}
  closeOnBackdrop={false}
  closeOnEscape={false}
  {error}
>
  <p>
    {$t("dashboard.retentionModal.examLabel")} <strong>{expiredExam.exam.title}</strong>
    {$t("dashboard.retentionModal.passedOn")}
    <strong>{expiredExam.exam.retentionUntil}</strong>
    ({$t("dashboard.retentionModal.daysAgo", { days: Math.abs(expiredExam.check.daysRemaining) })}).
  </p>
  <p>{$t("dashboard.retentionModal.question")}</p>

  {#snippet footer()}
    <Button severity="danger" disabled={busy} onClick={() => onDelete(expiredExam.exam)}>{$t("dashboard.retentionModal.deleteData")}</Button>
    <Button disabled={busy} onClick={extend}>{$t("dashboard.retentionModal.extendRetention")}</Button>
  {/snippet}
</Modal>
