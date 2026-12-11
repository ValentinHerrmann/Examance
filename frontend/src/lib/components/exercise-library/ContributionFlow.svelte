<script lang="ts">
  // Change proposals between shared exercises (issue #65, docs/dev/exercise_sharing.md) or exams (`kind="exam"`, issue #251, docs/dev/exam_sharing.md): proposing changes back to a source (`contribute` / `contributeExam`), deciding on a received one (`review`) and withdrawing an own one (`withdraw`). The lists stay on the page; this flow reports what to reload.
  import { get } from "svelte/store";
  import { ApiError, apiErrorMessage } from "#lib/api/client";
  import {
    acceptContribution,
    loadContribution,
    rejectContribution,
    submitContributions,
    withdrawContribution,
    type ContributionDetail,
  } from "#lib/api/exerciseContributions";
  import {
    acceptExamContribution,
    acceptMergePreview,
    contributeMergePreview,
    examPartResourcePath,
    fetchExamContributionLogo,
    loadExamContribution,
    rejectExamContribution,
    submitExamContribution,
    withdrawExamContribution,
    type ExamAcceptChoice,
    type ExamContributionDetail,
    type ExamPick,
  } from "#lib/api/examContributions";
  import { loadExamStructure } from "#lib/api/examSharing";
  import { loadContributionFiles } from "#lib/api/exerciseContributions";
  import { loadResyncPreview, type ResyncPreview } from "#lib/api/exerciseSharing";
  import type { ExamStructureView } from "#lib/exam/examStructure";
  import { loadExamLogoPreview } from "#lib/latex/logo";
  import type { ExamRecord } from "#lib/db/schema";
  import { loadExamContributeView } from "#lib/exam/examProposals";
  import { loadResultsInUse } from "#lib/exam/resultsInUse";
  import type { ExerciseGroup } from "#lib/exercise-library/groupExercises";
  import { translate, type TranslationKey } from "#lib/i18n";
  import { examRepository } from "#lib/repositories/examRepository";
  import { scheduleExamMirror } from "#lib/services/examSync";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { sessionStore } from "#lib/stores/session";
  import ReviewExamProposalModal from "#lib/components/exam/ReviewExamProposalModal.svelte";
  import ContributeModal, { type ExamContributeView } from "./ContributeModal.svelte";
  import ReviewContributionModal from "./ReviewContributionModal.svelte";

  interface Props {
    kind?: "exercise" | "exam";
    /** The proposal being withdrawn, for the list's busy state. */
    withdrawingId?: string;
    /** Success line for the page's notice. */
    onNotice: (message: string) => void;
    /** Error line for the page (withdraw has no dialog of its own). */
    onError: (message: string) => void;
    /** After an accepted proposal: the proposals and the library (or the exams) changed. */
    onAccepted?: () => Promise<void> | void;
    /** After a rejection or a withdrawal: the proposals and the sync status changed. */
    onDecided?: () => Promise<void> | void;
    /** After a submitted proposal: the sync status changed. */
    onSubmitted?: () => Promise<void> | void;
  }

  let { kind = "exercise", withdrawingId = $bindable(""), onNotice, onError, onAccepted, onDecided, onSubmitted }: Props = $props();

  const API = {
    exercise: { load: loadContribution, reject: rejectContribution, withdraw: withdrawContribution },
    exam: { load: loadExamContribution, reject: rejectExamContribution, withdraw: withdrawExamContribution },
  };
  let ops = $derived(API[kind]);

  /** The server's message, else the given fallback text. */
  const failText = (err: unknown, fallback: TranslationKey) => apiErrorMessage(err, translate(fallback));
  const sessionKey = () => get(sessionStore).sessionKey;

  let reviewId = $state("");
  let reviewDetail: ContributionDetail | ExamContributionDetail | null = $state.raw(null);
  /** Exam kind: the author's original as it is now (field comparison, results to keep) and its structure (outline, removals). */
  let reviewExam: ExamRecord | null = $state.raw(null);
  let reviewStructure: ExamStructureView | null = $state.raw(null);
  let isReviewBusy = $state(false);
  let reviewError = $state("");
  /** Set after a 409 on accept: the reloaded detail keeps the author's hand-merged text. */
  let reviewKeepEdits = $state(false);
  /** The group id or exam id being proposed from. */
  let contributeId = $state("");
  let contributePreview: ResyncPreview | null = $state.raw(null);
  let contributeExamView: ExamContributeView | null = $state.raw(null);
  let isContributeBusy = $state(false);
  let contributeError = $state("");

  export function review(item: { id: string; ownExamId?: string | null }) {
    reviewId = item.id;
    reviewDetail = null;
    reviewExam = null;
    reviewStructure = null;
    reviewKeepEdits = false;
    fetchReviewDetail(item.id);
    if (kind === "exam" && item.ownExamId) fetchReviewExam(item.id, item.ownExamId);
  }

  /** Applies the answer only while `id` is still the open review (a late one must not land on another). */
  async function fetchReviewDetail(id: string) {
    reviewError = "";
    try {
      const detail = await ops.load(id);
      if (reviewId === id) reviewDetail = detail;
    } catch (err) {
      if (reviewId === id) reviewError = failText(err, "exercises.contributions.loadFailed");
    }
  }

  /** Unreadable stays null: the table shows no current values, the outline is left out and applying in place is refused. */
  async function fetchReviewExam(id: string, examId: string) {
    const [exam, structure] = await Promise.all([
      examRepository.getById(examId, sessionKey()).catch(() => undefined),
      loadExamStructure(examId).catch(() => null),
    ]);
    if (reviewId !== id) return;
    reviewExam = exam ?? null;
    reviewStructure = structure;
  }

  /** The proposal part's files, for its PDFs and the exam preview. */
  function reviewPartFiles(id: string, partId: string) {
    const part = (reviewDetail as ExamContributionDetail | null)?.parts.find((p) => p.id === partId);
    return part ? loadContributionFiles(examPartResourcePath(id, partId), part.files) : Promise.resolve([]);
  }

  let reviewLogos = $derived(
    reviewExam && reviewId
      ? { current: async () => (await loadExamLogoPreview(reviewExam!.id)).bytes, proposed: () => fetchExamContributionLogo(reviewId) }
      : undefined,
  );

  function closeReview() {
    reviewId = "";
    reviewDetail = null;
  }

  /** Runs an accept; a 409 reloads the detail and keeps the author's edits. */
  async function runAccept(id: string, accept: () => Promise<void>, doneKey: TranslationKey) {
    isReviewBusy = true;
    reviewError = "";
    try {
      await accept();
      if (reviewId === id) closeReview();
      onNotice(translate(doneKey));
      await onAccepted?.();
    } catch (err) {
      if (reviewId !== id) return;
      reviewError = failText(err, "exercises.contributions.decideFailed");
      if (err instanceof ApiError && err.status === 409) {
        const fresh = await ops.load(id).catch(() => null);
        if (fresh && reviewId === id) {
          reviewKeepEdits = true;
          reviewDetail = fresh;
        }
      }
    } finally {
      isReviewBusy = false;
    }
  }

  function handleAcceptProposal(id: string, opts: { latexBody?: string; asVariant: boolean; variantKey?: string }) {
    return runAccept(id, () => acceptContribution(id, opts), "exercises.contributions.accepted");
  }

  /** In place, graded exercises and versions with submissions of the original are read here (hybrid results count) and kept. */
  async function handleAcceptExamProposal(id: string, choice: Omit<ExamAcceptChoice, "keepExerciseIds" | "keepVersionIds">) {
    const original = reviewExam;
    const key = sessionKey();
    let keep = {};
    if (choice.mode === "in_place") {
      isReviewBusy = true;
      const used = original ? await loadResultsInUse(original, key) : null;
      isReviewBusy = false;
      if (!used) {
        if (reviewId === id) reviewError = translate("examSharing.proposals.resultsFailed");
        return;
      }
      keep = { keepExerciseIds: [...used.gradedExerciseIds], keepVersionIds: [...used.versionsWithSubmissions] };
    }
    const doneKey = choice.mode === "in_place" ? "examSharing.proposals.acceptedInPlace" : "examSharing.proposals.acceptedNewExam";
    await runAccept(id, async () => {
      await acceptExamContribution(id, { ...choice, ...keep });
      if (original && choice.mode === "in_place") emitExamChanged(original.id);
      scheduleExamMirror(key);
    }, doneKey);
  }

  async function handleRejectProposal(id: string, note: string) {
    isReviewBusy = true;
    reviewError = "";
    try {
      await ops.reject(id, note);
      if (reviewId === id) closeReview();
      await onDecided?.();
    } catch (err) {
      if (reviewId === id) reviewError = failText(err, "exercises.contributions.decideFailed");
    } finally {
      isReviewBusy = false;
    }
  }

  export async function withdraw(item: { id: string }) {
    withdrawingId = item.id;
    onError("");
    try {
      await ops.withdraw(item.id);
      await onDecided?.();
    } catch (err) {
      onError(failText(err, "exercises.contributions.decideFailed"));
    } finally {
      withdrawingId = "";
    }
  }

  let contributeExamTarget: ExamRecord | null = null;

  export function contribute(group: ExerciseGroup) {
    contributeId = group.groupId;
    contributePreview = null;
    fetchContribute(group.groupId);
  }

  export function contributeExam(exam: ExamRecord) {
    contributeExamTarget = exam;
    contributeId = exam.id;
    contributeExamView = null;
    fetchContribute(exam.id);
  }

  async function fetchContribute(id: string) {
    contributeError = "";
    try {
      if (kind === "exercise") {
        const preview = await loadResyncPreview(id);
        if (contributeId === id) contributePreview = preview;
        return;
      }
      const view = contributeExamTarget ? await loadExamContributeView(contributeExamTarget, sessionKey()) : null;
      if (contributeId !== id) return;
      if (view) contributeExamView = view;
      else contributeError = translate("examSharing.proposals.unavailable");
    } catch (err) {
      if (contributeId === id) contributeError = failText(err, "exercises.contributions.loadFailed");
    }
  }

  async function handleSubmitContribution(pick: ExamPick, message: string) {
    const id = contributeId;
    if (!id) return;
    isContributeBusy = true;
    contributeError = "";
    try {
      if (kind === "exam") await submitExamContribution(id, pick, message);
      else await submitContributions(id, pick.exerciseIds, message);
      if (contributeId === id) contributeId = "";
      onNotice(translate(kind === "exam" ? "examSharing.proposals.submitted" : "exercises.contributions.submitted"));
      await onSubmitted?.();
    } catch (err) {
      if (contributeId === id) contributeError = failText(err, "exercises.contributions.submitFailed");
    } finally {
      isContributeBusy = false;
    }
  }
</script>

<ContributeModal
  open={!!contributeId}
  {kind}
  preview={contributePreview}
  exam={contributeExamView}
  email={$sessionStore.email ?? ""}
  busy={isContributeBusy}
  error={contributeError}
  onRetry={() => fetchContribute(contributeId)}
  loadPreview={(pick) => contributeMergePreview(contributeId, pick)}
  onSubmit={handleSubmitContribution}
  onClose={() => (contributeId = "")}
/>

{#if kind === "exam"}
  <ReviewExamProposalModal
    open={!!reviewId}
    detail={reviewDetail as ExamContributionDetail | null}
    current={reviewExam}
    currentStructure={reviewStructure}
    logos={reviewLogos}
    loadPreview={acceptMergePreview}
    partFiles={reviewPartFiles}
    busy={isReviewBusy}
    error={reviewError}
    keepEdits={reviewKeepEdits}
    onRetry={() => fetchReviewDetail(reviewId)}
    onAccept={handleAcceptExamProposal}
    onReject={handleRejectProposal}
    onClose={closeReview}
  />
{:else}
  <ReviewContributionModal
    open={!!reviewId}
    detail={reviewDetail as ContributionDetail | null}
    busy={isReviewBusy}
    error={reviewError}
    keepEdits={reviewKeepEdits}
    onRetry={() => fetchReviewDetail(reviewId)}
    onAccept={handleAcceptProposal}
    onReject={handleRejectProposal}
    onClose={closeReview}
  />
{/if}
