<script lang="ts">
  import type { ContributionSummary } from "#lib/api/exerciseContributions";
  import type { ExamContributionSummary } from "#lib/api/examContributions";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Badge, Button } from "#lib/components/ui";
  import ContributionKindBadge from "./ContributionKindBadge.svelte";
  import { faArrowUpRightFromSquare, faMagnifyingGlass, faRotateLeft, faXmark } from "@fortawesome/free-solid-svg-icons";

  type Item = ContributionSummary | ExamContributionSummary;

  /** The "Proposals" view: proposals to my shared exercises (issue #65) or exams (`kind="exam"`, issue #251) and the ones I sent. */
  interface Props {
    kind?: "exercise" | "exam";
    incoming?: Item[];
    outgoing?: Item[];
    isLoading?: boolean;
    /** The load failed (reported by the page): show no "nothing here" texts. */
    error?: boolean;
    busyId?: string;
    onReview: (item: Item) => void;
    onWithdraw: (item: Item) => void;
    /** Jump to the own exercise group in the library, or open the own exam. */
    onOpen: (id: string) => void;
    /** Show only proposals about this own group or exam (set from the tag on a card). */
    focusId?: string;
    focusName?: string;
    onClearFocus: () => void;
  }

  let {
    kind = "exercise",
    incoming = [],
    outgoing = [],
    isLoading = false,
    error = false,
    busyId = "",
    onReview,
    onWithdraw,
    onOpen,
    focusId = "",
    focusName = "",
    onClearFocus,
  }: Props = $props();

  const isExam = (item: Item): item is ExamContributionSummary => "partCount" in item;
  /** The viewer's own group or exam the proposal is about. */
  const ownIdOf = (item: Item) => (isExam(item) ? item.ownExamId : item.libraryGroupId);
  /** Where "Open" goes: an accepted exam proposal opens the exam it went into. */
  const openIdOf = (item: Item) => (isExam(item) ? (item.resultExamId ?? item.ownExamId) : item.libraryGroupId);
  const inFocus = (item: Item) => !focusId || ownIdOf(item) === focusId;
  let shownOutgoing = $derived(outgoing.filter(inFocus));

  const statusSeverity = { pending: "warning", accepted: "success", rejected: "danger", withdrawn: "secondary" } as const;
  const statusKey = {
    pending: "exercises.contributions.status.pending",
    accepted: "exercises.contributions.status.accepted",
    rejected: "exercises.contributions.status.rejected",
    withdrawn: "exercises.contributions.status.withdrawn",
  } as const;
  const TEXT = {
    exercise: {
      untitled: "exercises.untitled",
      targetGone: "exercises.contributions.targetGoneShort",
      open: "exercises.contributions.openInLibrary",
      incoming: "exercises.contributions.incoming",
      noIncoming: "exercises.contributions.noIncoming",
    },
    exam: {
      untitled: "dashboard.examList.untitledExam",
      targetGone: "examSharing.proposals.targetGoneShort",
      open: "dashboard.examList.openExam",
      incoming: "examSharing.proposals.incoming",
      noIncoming: "examSharing.proposals.noIncoming",
    },
  } as const;
  let text = $derived(TEXT[kind]);

  let sortedIncoming = $derived(
    incoming.filter(inFocus).sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")),
  );
</script>

{#snippet card(item: Item)}
  {@const openId = openIdOf(item)}
  <li class="flex flex-col gap-2 rounded-xl border border-line bg-surface-raised p-3 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex min-w-0 flex-col gap-1">
      <div class="flex flex-wrap items-center gap-2">
        <span class="min-w-0 break-words font-semibold text-content">{(isExam(item) ? item.examTitle : item.exerciseName) || $t(text.untitled)}</span>
        {#if isExam(item)}
          {#if item.headerProposed}<Badge severity="info">{$t("examSharing.proposals.headerBadge")}</Badge>{/if}
          {#if item.partCount > 0}<Badge>{$t("examSharing.proposals.partCount", { count: item.partCount })}</Badge>{/if}
        {:else}
          <ContributionKindBadge kind={item.kind} subtle />
          {#if item.variantKey}
            <Badge>{item.variantKey}</Badge>
          {/if}
        {/if}
        <Badge severity={statusSeverity[item.status]}>{$t(statusKey[item.status])}</Badge>
        {#if item.status === "pending" && item.direction === "incoming" && (item.stale || item.targetGone)}
          <Badge severity="warning">{item.targetGone ? $t(text.targetGone) : $t("exercises.contributions.staleShort")}</Badge>
        {/if}
      </div>
      <span class="text-xs text-muted">
        {item.direction === "incoming"
          ? $t("exercises.contributions.from", { email: item.counterpartEmail ?? "" })
          : $t("exercises.contributions.to", { email: item.counterpartEmail ?? "" })}
        · {$fmt.date(item.createdAt)}
      </span>
      {#if item.message}
        <span class="min-w-0 break-words text-sm text-content">“{item.message}”</span>
      {/if}
      {#if item.decisionNote}
        <span class="min-w-0 break-words text-sm text-muted">{$t("exercises.contributions.note", { note: item.decisionNote })}</span>
      {:else if isExam(item) && item.status === "rejected" && item.targetGone}
        <span class="min-w-0 break-words text-sm text-muted">{$t("examSharing.proposals.erasedNote")}</span>
      {/if}
    </div>
    <div class="flex shrink-0 flex-wrap gap-2">
      {#if openId}
        <Button variant="text" severity="secondary" size="sm" icon={faArrowUpRightFromSquare} onClick={() => onOpen(openId)}>
          {$t(text.open)}
        </Button>
      {/if}
      {#if item.direction === "incoming" && item.status === "pending"}
        <Button size="sm" icon={faMagnifyingGlass} onClick={() => onReview(item)}>{$t("exercises.contributions.review")}</Button>
      {:else if item.direction === "outgoing" && item.status === "pending"}
        <Button variant="outlined" severity="secondary" size="sm" icon={faRotateLeft} loading={busyId === item.id} onClick={() => onWithdraw(item)}>
          {$t("exercises.contributions.withdraw")}
        </Button>
      {/if}
    </div>
  </li>
{/snippet}

{#if isLoading}
  <div class="py-4 xl:p-12 text-center text-muted">{$t("exercises.contributions.loading")}</div>
{:else if !error}
  <div class="flex flex-col gap-6">
    {#if focusId}
      <div class="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm text-content">
        <span class="min-w-0 break-words">{$t("exercises.contributions.focusedOn", { name: focusName || $t(text.untitled) })}</span>
        <Button variant="text" severity="secondary" size="sm" icon={faXmark} onClick={onClearFocus}>{$t("exercises.contributions.showAll")}</Button>
      </div>
    {/if}
    <section class="flex flex-col gap-2">
      <h2 class="m-0 text-base font-semibold text-content">{$t(text.incoming)}</h2>
      {#if sortedIncoming.length === 0}
        <p class="m-0 text-sm text-muted">{$t(text.noIncoming)}</p>
      {:else}
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each sortedIncoming as item (item.id)}{@render card(item)}{/each}
        </ul>
      {/if}
    </section>
    <section class="flex flex-col gap-2">
      <h2 class="m-0 text-base font-semibold text-content">{$t("exercises.contributions.outgoing")}</h2>
      {#if shownOutgoing.length === 0}
        <p class="m-0 text-sm text-muted">{$t("exercises.contributions.noOutgoing")}</p>
      {:else}
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each shownOutgoing as item (item.id)}{@render card(item)}{/each}
        </ul>
      {/if}
    </section>
  </div>
{/if}
