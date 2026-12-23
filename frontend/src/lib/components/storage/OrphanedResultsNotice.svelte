<script lang="ts">
  import { Alert, Button, ConfirmDialog } from "#lib/components/ui";
  import { t, translate } from "#lib/i18n";
  import { orphanedResults, removeOrphanedResults, type OrphanedExam } from "#lib/services/orphanedResults";
  import { tellUser } from "#lib/stores/appDialogs";
  import { errorText } from "#lib/utils/errorText";

  /** Results in this browser whose exam is gone from the server: the teacher keeps or deletes them; "later" changes nothing and asks again after the next start. */
  let dismissed = $state(false);
  let question = $state.raw<OrphanedExam | null>(null);
  let busy = $state(false);

  const titleOf = (exam: OrphanedExam) => exam.title ?? $t("storagePolicy.orphaned.untitled");

  async function confirm() {
    if (!question) return;
    busy = true;
    try {
      if (!(await removeOrphanedResults(question.examId))) await tellUser(translate("storagePolicy.orphaned.backAgain"));
    } catch (err) {
      await tellUser(translate("storagePolicy.orphaned.failed", { message: errorText(err) }), { severity: "error" });
    } finally {
      busy = false;
      question = null;
    }
  }
</script>

{#if $orphanedResults.length > 0 && !dismissed}
  <Alert severity="warning" title={$t("storagePolicy.orphaned.heading")} class="mx-3 mt-2 sm:mx-4">
    {$t("storagePolicy.orphaned.body")}
    <ul class="m-0 mt-2 list-none space-y-1 p-0">
      {#each $orphanedResults as exam (exam.examId)}
        <li class="flex flex-wrap items-center gap-2">
          <span class="min-w-0 break-words">{$t("storagePolicy.orphaned.item", { title: titleOf(exam), students: exam.students, papers: exam.papers })}</span>
          <Button variant="outlined" severity="danger" size="sm" onClick={() => (question = exam)}>{$t("storagePolicy.orphaned.delete")}</Button>
        </li>
      {/each}
    </ul>
    {#snippet actions()}
      <Button variant="text" severity="secondary" size="sm" onClick={() => (dismissed = true)}>{$t("storagePolicy.orphaned.later")}</Button>
    {/snippet}
  </Alert>
{/if}

<ConfirmDialog
  open={question !== null}
  title={$t("storagePolicy.orphaned.confirmTitle")}
  message={question ? $t("storagePolicy.orphaned.confirmBody", { title: titleOf(question) }) : ""}
  confirmText={$t("storagePolicy.orphaned.delete")}
  cancelText={$t("storagePolicy.orphaned.keep")}
  severity="danger"
  {busy}
  onConfirm={confirm}
  onCancel={() => (question = null)}
/>
