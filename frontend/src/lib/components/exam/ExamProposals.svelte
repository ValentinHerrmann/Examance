<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { apiErrorMessage } from "#lib/api/client";
  import {
    listExamContributions,
    loadExamContributionSummary,
    type ExamContributionSummary,
  } from "#lib/api/examContributions";
  import { translate } from "#lib/i18n";
  import { Alert, FloatingNotice } from "#lib/components/ui";
  import ContributionFlow from "#lib/components/exercise-library/ContributionFlow.svelte";
  import ContributionList from "#lib/components/exercise-library/ContributionList.svelte";

  /** The "Proposals" tab of the exam list (issue #251): proposals to my shared exams and the ones I sent, with review and withdraw. Always mounted while sharing is on, so the tab badge and card tags stay current; the list loads and shows while `active`. */
  interface Props {
    active: boolean;
    /** Pending incoming proposals, for the tab badge. */
    pending?: number;
    /** Pending proposals (incoming and outgoing) by own exam id, for the card tags. */
    byExam?: Map<string, number>;
    onOpenExam: (examId: string) => void;
    /** After an accepted proposal: the exams changed. */
    onChanged: () => Promise<void> | void;
  }

  let { active, pending = $bindable(0), byExam = $bindable(new Map()), onOpenExam, onChanged }: Props = $props();

  let incoming: ExamContributionSummary[] = $state.raw([]);
  let outgoing: ExamContributionSummary[] = $state.raw([]);
  let loading = $state(false);
  let failed = $state(false);
  let error = $state("");
  let withdrawingId = $state("");
  let focusId = $state("");
  let focusName = $state("");
  let flow: ReturnType<typeof ContributionFlow> | undefined = $state();
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();

  export async function load(): Promise<void> {
    loading = true;
    failed = false;
    error = "";
    try {
      [incoming, outgoing] = await Promise.all([listExamContributions("incoming"), listExamContributions("outgoing")]);
      pending = incoming.filter((c) => c.status === "pending").length;
    } catch (err) {
      failed = true;
      error = apiErrorMessage(err, translate("exercises.contributions.loadFailed"));
    } finally {
      loading = false;
    }
  }

  /** The counts only; a failure keeps the last ones. */
  export async function refreshSummary(): Promise<void> {
    try {
      ({ incomingPending: pending, byExam } = await loadExamContributionSummary());
    } catch (e) {
      console.warn("Could not count exam proposals:", e);
    }
  }

  /** Shows only the proposals about one own exam (from a card's tag); empty shows all. */
  export function focus(examId = "", name = ""): void {
    focusId = examId;
    focusName = name;
  }

  async function decided(): Promise<void> {
    await Promise.all([load(), refreshSummary()]);
  }

  onMount(() => void refreshSummary());

  $effect.pre(() => {
    const on = active;
    untrack(() => {
      if (on) void load();
    });
  });
</script>

{#if active}
  {#if error}
    <Alert severity="danger" class="mb-3 xl:mb-6" onDismiss={() => (error = "")}>{error}</Alert>
  {/if}
  <ContributionList
    kind="exam"
    {incoming}
    {outgoing}
    isLoading={loading && incoming.length === 0 && outgoing.length === 0}
    error={failed}
    busyId={withdrawingId}
    onReview={(item) => flow?.review(item)}
    onWithdraw={(item) => flow?.withdraw(item)}
    onOpen={onOpenExam}
    {focusId}
    {focusName}
    onClearFocus={() => focus()}
  />
{/if}

<ContributionFlow
  bind:this={flow}
  kind="exam"
  bind:withdrawingId
  onNotice={(message) => notice?.show({ message, timeoutMs: 6000 })}
  onError={(message) => (error = message)}
  onAccepted={async () => {
    await Promise.all([decided(), onChanged()]);
  }}
  onDecided={decided}
/>

<FloatingNotice bind:this={notice} placement="bottom" />
