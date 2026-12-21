<script lang="ts">
  // The objection dialog of the current submission (issue #226): the objected items with their score and reply field, then the send step, at every screen size (the slim score panel has no room for the threads, issue #328). Drafts live in `reviewStore`, so the inline threads and this dialog share them. Sending saves the scores, republishes the result under the same link and sends the replies.
  import { get } from "svelte/store";
  import type { ExerciseRecord, SubmissionRecord } from "#lib/db/schema";
  import { t } from "#lib/i18n";
  import { Button, Checkbox, Modal, actionIcons } from "#lib/components/ui";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { exerciseParts, hasPartValues, partOverrideKey } from "#lib/grading/partScores";
  import { exerciseTag, resetExercise, resetPart, scoresLoaded, setPart, setTotal } from "#lib/grading/scoreEdits";
  import { reviewStore } from "#lib/grading/reviewStore";
  import { isMcQuestion } from "#lib/grading/mcScore";
  import { mcCheckOwnsScore } from "#lib/grading/mcBoxOptions";
  import { sendReviewReply } from "#lib/sharing/reviewService";
  import ReviewThread from "./ReviewThread.svelte";
  import ScoreRow from "./ScoreRow.svelte";

  function readonlyReason(ex: ExerciseRecord, locked: boolean): string | undefined {
    if (locked) return $t("grading.scoreEntry.mcReadonly");
    return exerciseParts(ex).length > 0 ? $t("grading.scoreEntry.sumOfParts") : undefined;
  }

  interface Props {
    examId: string;
    sub: SubmissionRecord;
    exercises: ExerciseRecord[];
    /** Saves the pending score edits first; rejects when that fails. */
    onFlush: () => Promise<void>;
    /** An exercise pass (issue #236): the dialog shows only the pass's exercise, and the reply waits until every objected item has a reply text (one republish and one mail per student). */
    held?: boolean;
  }

  let { examId, sub, exercises, onFlush, held = false }: Props = $props();

  let thread = $derived($reviewStore.thread);

  const objected = (key: string) => Boolean(thread?.objections[key]?.trim());
  // Objected items without a reply text yet; a points change answers them too, but that is known only after sending (issue #280).
  let unanswered = $derived(Object.keys(thread?.objections ?? {}).filter((k) => objected(k) && !$reviewStore.drafts[k]?.trim()).length);
  const close = () => reviewStore.patch({ dialog: null });

  async function send() {
    await sendReviewReply(examId, sub, onFlush);
    if (!get(reviewStore).error) close();
  }
</script>

<Modal
  open={$reviewStore.dialog !== null}
  size="large"
  tall
  title={$t("review.bar.title")}
  error={$reviewStore.error}
  onClose={() => { if (!$reviewStore.sending) close(); }}
>
  <div class="flex flex-col gap-4">
    {#each exercises as ex (ex.id)}
      {@const parts = $gradingStore.partInputs[ex.id]}
      <!-- As in ScoreEntry: an MC score the MC check owns changes only there (#461). -->
      {@const locked = isMcQuestion(ex) && mcCheckOwnsScore(ex, $gradingStore.mcState[ex.id]?.omrMeta)}
      {#if objected(ex.id)}
        <div class="flex flex-col gap-2">
          <div class="overflow-hidden rounded-md border border-line"><ScoreRow
            loading={!scoresLoaded($gradingStore)}
            value={$gradingStore.scoreInputs[ex.id]}
            max={ex.maxPoints}
            active={false}
            manual={!!$gradingStore.manualOverride[ex.id] && !hasPartValues(parts)}
            readonlyReason={readonlyReason(ex, locked)}
            resettable={!locked}
            inputId={`review-score-${ex.id}`}
            onSelect={() => {}}
            onValue={(v) => setTotal(ex, v)}
            onReset={() => resetExercise(ex)}
          >
            {#snippet label()}<span class="text-xs font-bold text-content">{exerciseTag(ex)}</span>{/snippet}
          </ScoreRow></div>
          <ReviewThread itemKey={ex.id} />
        </div>
      {/if}
      {#each exerciseParts(ex) as part (part.label)}
        {#if objected(partOverrideKey(ex.id, part.label))}
          <div class="flex flex-col gap-2">
            <div class="overflow-hidden rounded-md border border-line"><ScoreRow
              loading={!scoresLoaded($gradingStore)}
              value={parts?.[part.label]}
              max={part.max}
              active={false}
              manual={!!$gradingStore.manualOverride[partOverrideKey(ex.id, part.label)]}
              ariaLabel={$t("grading.scoreEntry.partRowLabel", { label: part.label })}
              onSelect={() => {}}
              onValue={(v) => setPart(ex, part.label, v)}
              onReset={() => resetPart(ex, part.label)}
            >
              {#snippet label()}
                <span class="text-xs font-bold text-content">{exerciseTag(ex)}</span>
                <span class="text-xs font-semibold text-content">{$t("grading.scoreEntry.partRowLabel", { label: part.label })}</span>
              {/snippet}
            </ScoreRow></div>
            <ReviewThread itemKey={partOverrideKey(ex.id, part.label)} />
          </div>
        {/if}
      {/each}
    {/each}
  </div>
  <p class="m-0 mt-4 text-sm text-muted">{$t("review.bar.hint")}</p>
  {#if held && unanswered > 0}
    <p class="m-0 mt-1 text-sm text-muted">{$t("review.bar.held", { count: unanswered })}</p>
  {:else if unanswered > 0}
    <p class="m-0 mt-1 text-sm text-warning-fg">{$t("review.bar.unanswered", { count: unanswered })}</p>
  {/if}

  {#snippet footer()}
    {#if $reviewStore.canMail}
      <Checkbox class="mr-auto" checked={$reviewStore.notify} label={$t("review.bar.notify")} disabled={$reviewStore.sending} onChange={(on) => reviewStore.patch({ notify: on })} />
    {:else if $reviewStore.mailBlocked}
      <div class="mr-auto min-w-0">
        <Checkbox checked={false} label={$t("review.bar.notify")} disabled />
        <p class="m-0 text-xs text-muted">{$t("review.bar.notifyNoFactor")}</p>
      </div>
    {/if}
    <Button icon={actionIcons.send} loading={$reviewStore.sending} disabled={$reviewStore.sending || $reviewStore.lockFailed || (held && unanswered > 0)} onClick={send}>
      {thread?.repliedAt ? $t("review.bar.resend") : $t("review.bar.send")}
    </Button>
  {/snippet}
</Modal>
