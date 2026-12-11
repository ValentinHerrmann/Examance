<script lang="ts">
  import { t, translate } from "#lib/i18n";
  import { ApiError, apiErrorMessage } from "#lib/api/client";
  import { bulkExamSharing, setExamSharing, unlinkExam, withheldNames } from "#lib/api/examSharing";
  import type { ExamRecord } from "#lib/db/schema";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { sessionStore } from "#lib/stores/session";
  import { ConfirmDialog, FloatingNotice } from "#lib/components/ui";
  import ShareExerciseModal from "#lib/components/exercise-library/ShareExerciseModal.svelte";
  import ContributionFlow from "#lib/components/exercise-library/ContributionFlow.svelte";
  import ExamResyncFlow from "./ExamResyncFlow.svelte";

  /** The sharing actions on own exams (issue #251): share or stop sharing one or several, update a fork from its parent, propose its changes back, unlink it. Used by the exam list and the exam Overview; opened through `share()`, `update()`, `propose()`, `unlink()`. */
  interface Props {
    /** Reloads the caller's data after a change. */
    onChanged: () => Promise<void> | void;
  }

  let { onChanged }: Props = $props();

  let targets = $state.raw<ExamRecord[]>([]);
  let sharing = $state<boolean | null>(null);
  let unlinking = $state.raw<ExamRecord | null>(null);
  let busy = $state(false);
  let error = $state("");
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  let resync: ReturnType<typeof ExamResyncFlow> | undefined = $state();
  let proposals: ReturnType<typeof ContributionFlow> | undefined = $state();

  const titleOf = (exam: ExamRecord) => exam.title || translate("dashboard.examList.untitledExam");

  /** Asks before sharing (`shared` true) or stopping to share the given own exams. */
  export function share(exams: ExamRecord[], shared: boolean): void {
    if (!exams.length) return;
    targets = exams;
    error = "";
    sharing = shared;
  }

  export function update(exam: ExamRecord): void {
    resync?.open(exam);
  }

  /** Proposes the fork's changes to its original's author. */
  export function propose(exam: ExamRecord): void {
    proposals?.contributeExam(exam);
  }

  export function unlink(exam: ExamRecord): void {
    error = "";
    unlinking = exam;
  }

  function closeShare(): void {
    sharing = null;
    targets = [];
  }

  function show(message: string): void {
    notice?.show({ message, timeoutMs: 6000 });
  }

  async function done(ids: string[], message: string): Promise<void> {
    for (const id of ids) emitExamChanged(id);
    closeShare();
    show(message);
    await onChanged();
  }

  async function confirmShare(): Promise<void> {
    const shared = sharing === true;
    busy = true;
    error = "";
    try {
      if (targets.length === 1) {
        const { libraryGroupsShared } = await setExamSharing(targets[0].id, shared);
        let message = translate("examSharing.notice.unshared");
        if (shared) {
          message = libraryGroupsShared > 0
            ? translate("examSharing.notice.sharedGroups", { count: libraryGroupsShared })
            : translate("examSharing.notice.shared");
        }
        await done([targets[0].id], message);
      } else {
        const res = await bulkExamSharing(targets.map((e) => e.id), shared);
        const skipped = targets.filter((e) => res.skippedWithheld.includes(e.id)).map(titleOf);
        const message = translate(shared ? "examSharing.notice.bulkShared" : "examSharing.notice.bulkUnshared", { count: res.exams });
        await done(targets.map((e) => e.id), skipped.length ? `${message} ${translate("examSharing.notice.skipped", { titles: skipped.join(", ") })}` : message);
      }
    } catch (err) {
      error =
        err instanceof ApiError && err.code === "ERR_EXAM_SHARE_WITHHELD"
          ? translate("examSharing.notice.withheld", { names: withheldNames(err.body?.detail) })
          : apiErrorMessage(err, translate("examSharing.notice.failed"));
    } finally {
      busy = false;
    }
  }

  async function confirmUnlink(): Promise<void> {
    if (!unlinking) return;
    const exam = unlinking;
    busy = true;
    error = "";
    try {
      await unlinkExam(exam.id);
      emitExamChanged(exam.id);
      unlinking = null;
      show(translate("forks.unlinked"));
      await onChanged();
    } catch (err) {
      error = apiErrorMessage(err, translate("examSharing.notice.unlinkFailed"));
    } finally {
      busy = false;
    }
  }

  async function resynced(exam: ExamRecord): Promise<void> {
    show(translate("examSharing.resync.done"));
    emitExamChanged(exam.id);
    await onChanged();
  }
</script>

<ShareExerciseModal
  open={sharing !== null}
  kind="exam"
  mode={targets.length === 1 ? "single" : "selected"}
  shared={sharing === false}
  name={targets.length === 1 ? titleOf(targets[0]) : ""}
  names={targets.map(titleOf)}
  email={$sessionStore.email ?? ""}
  {busy}
  {error}
  onConfirm={confirmShare}
  onClose={closeShare}
/>

<ConfirmDialog
  open={!!unlinking}
  title={$t("forks.unlink")}
  message={$t("forks.unlinkConfirm")}
  confirmText={$t("forks.unlink")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  {error}
  onConfirm={confirmUnlink}
  onCancel={() => (unlinking = null)}
/>

<ExamResyncFlow bind:this={resync} onDone={resynced} />

<ContributionFlow bind:this={proposals} kind="exam" onNotice={show} onError={(message) => message && show(message)} onSubmitted={onChanged} />

<FloatingNotice bind:this={notice} placement="bottom" />
