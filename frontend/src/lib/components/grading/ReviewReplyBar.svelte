<script lang="ts">
  // One footer row for the open objection of the current submission (issue #226): status plus the button that opens the review dialog. Shown only when the submission has an objection.
  import { t } from "#lib/i18n";
  import { Button, Icon } from "#lib/components/ui";
  import { faCommentDots } from "@fortawesome/free-solid-svg-icons";
  import { reviewStore } from "#lib/grading/reviewStore";
  import { resendReviewMail, showReview } from "#lib/sharing/reviewService";
  import type { ExerciseRecord, SubmissionRecord } from "#lib/db/schema";
  import { formatDate } from "#lib/utils/format";
  import ReviewDialog from "./ReviewDialog.svelte";

  const MAIL_FAILED = { quota: "review.bar.mailQuota", unclear: "review.bar.mailUnclear", error: "review.bar.mailFailed" } as const;

  interface Props {
    examId: string;
    sub: SubmissionRecord | undefined;
    exercises: ExerciseRecord[];
    /** Saves the pending score edits first; rejects when that fails. */
    onFlush: () => Promise<void>;
    /** An exercise pass (issue #236): the reply goes out only once every objected item is answered. */
    held?: boolean;
  }

  let { examId, sub, exercises, onFlush, held = false }: Props = $props();

  let thread = $derived($reviewStore.thread);
  let mine = $derived(Boolean(sub && $reviewStore.submissionId === sub.id && thread?.submittedAt));
  // A reply that leaves an objected item unanswered keeps it open (issue #280).
  let answeredKey = $derived(thread?.replyComplete === false ? ("review.bar.partial" as const) : ("review.bar.answered" as const));
  let mailText = $derived($reviewStore.mailFailed ? MAIL_FAILED[$reviewStore.mailFailed] : ("review.bar.sent" as const));
  let status = $derived(
    thread?.repliedAt
      ? $t(answeredKey, { date: formatDate(thread.repliedAt) })
      : $t("review.bar.open", { date: formatDate(thread?.submittedAt ?? "") })
  );
</script>

{#if mine && thread && sub}
  <div class="flex items-center gap-2">
    <Icon icon={faCommentDots} class="text-warning-fg" />
    {#if thread.unreadable}
      <p class="m-0 min-w-0 flex-1 text-xs text-warning-fg">{$t("review.thread.unreadable")}</p>
    {:else}
      <p class="m-0 min-w-0 flex-1 truncate text-xs text-muted" title={status}>{status}</p>
      {#if $reviewStore.lockFailed}
        <Button size="sm" variant="outlined" severity="secondary" onClick={() => showReview(examId, sub)}>{$t("review.bar.retry")}</Button>
      {:else}
        <Button size="sm" variant="outlined" severity="secondary" onClick={() => reviewStore.patch({ dialog: "items" })}>
          {$t("review.bar.edit")}
        </Button>
      {/if}
    {/if}
  </div>
  {#if !$reviewStore.dialog}
    {#if $reviewStore.error}
      <p class="m-0 text-xs text-danger-fg">{$reviewStore.error}</p>
    {:else if $reviewStore.sentAt || $reviewStore.mailFailed}
      <p class="m-0 flex items-center gap-2 text-xs {$reviewStore.mailFailed ? 'text-warning-fg' : 'text-success-fg'}">
        <span class="min-w-0 flex-1">{$t(mailText)}</span>
        {#if $reviewStore.mailFailed}
          <Button size="sm" variant="text" severity="secondary" disabled={$reviewStore.sending} onClick={resendReviewMail}>{$t("review.bar.resendMail")}</Button>
        {/if}
      </p>
    {/if}
  {/if}
  <ReviewDialog {examId} {sub} {exercises} {onFlush} {held} />
{:else if $reviewStore.error}
  <p class="m-0 text-xs text-warning-fg">{$t("review.bar.loadFailed", { message: $reviewStore.error })}</p>
{/if}
