<script lang="ts">
  import { gradeLabelText } from "#lib/analytics/gradeLabel";
  import type { ExamRecord, SubmissionRecord } from "#lib/db/schema";
  import { examCourse } from "#lib/utils/examLabel";
  import { t } from "#lib/i18n";
  import { faArrowLeft, faChevronLeft, faChevronRight, faForwardFast } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Button, SaveStatus } from "#lib/components/ui";
  import type { AutosaveStatus } from "#lib/utils/autosave";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import GradingViewSwitches from "./GradingViewSwitches.svelte";
  import { joinKey } from "#lib/crypto/pseudonymKey";
  import { untrack, type Snippet } from "svelte";
  import { findVersion, hasSeveralVersions } from "#lib/exam/versions";
  import type { PassUnit } from "#lib/grading/exercisePass";

  interface Props {
    exam: ExamRecord | null;
    currentIndex: number;
    submissionsLength: number;
    currentSub: SubmissionRecord | undefined;
    calculatedGrade: { grade: string; label: string } | null;
    /** The autosave's state, next to the student it belongs to (issue #233). */
    saveStatus: AutosaveStatus;
    /** An exercise pass (issue #236): the position counts the pass's students. */
    unit?: PassUnit | null;
    /** Where the back link goes: the grading start page, or for an objection pass the Objections tab. */
    backHref: string;
    /** A pass's own part of the row (exercise, parts switch, AI note) in place of the exam's name. */
    lead?: Snippet;
    /** A pass's main button (Confirm & next / Next) in place of the next arrow. */
    next?: Snippet;
    /** An exercise pass's points field from `md` (issue #237): it replaces the score card there. */
    score?: Snippet;
    /** A pass's slim full-width line under the row (the AI reason); it renders nothing when empty. */
    note?: Snippet;
    /** Student switches; persistence and navigation stay route-owned (issue #330: the arrows sit at the student, not in the score card). */
    onPrev: () => void;
    onNext: () => void;
    /** Jumps to the next student after this one who still needs grading; disabled at the last one (no wrap-around). */
    onNextUngraded?: () => void;
    nextUngradedDisabled?: boolean;
  }

  let {
    exam,
    currentIndex,
    submissionsLength,
    currentSub,
    calculatedGrade,
    saveStatus,
    unit = null,
    backHref,
    lead,
    next,
    score,
    note,
    onPrev,
    onNext,
    onNextUngraded,
    nextUngradedDisabled = false
  }: Props = $props();

  // Only exams printed in several versions show which one this booklet is.
  let versionLabel = $derived(exam && currentSub && hasSeveralVersions(exam) ? findVersion(exam, currentSub.versionId).label : null);

  // A version-1 value can be the QR text including the student's name (issue #80): never render it, only the keyed pseudonym (what the server stores once re-keyed).
  let displayId = $state("");
  let idSeq = 0;

  $effect.pre(() => {
    const sub = currentSub;
    untrack(() => {
      const seq = ++idSeq;
      displayId = "";
      if (!sub?.pseudonymHmac) return;
      joinKey(sub).then(
        (hex) => {
          if (seq === idSeq) displayId = hex;
        },
        () => undefined
      );
    });
  });
</script>

<div
  class="z-10 flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-surface-sunken px-3 py-1 {lead ? '' : 'lg:flex-nowrap lg:py-0'}"
>
  <div class="flex min-w-0 items-center gap-3">
    <Button
      href={backHref}
      size="sm"
      variant="outlined"
      severity="secondary"
      icon={faArrowLeft}
      title={$t("grading.pass.backTitle")}
    >{$t("grading.pass.back")}</Button>
    {#if lead}
      {@render lead()}
    {:else}
      <div class="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
        <h1 class="m-0 min-w-0 overflow-hidden text-ellipsis text-base font-semibold text-content">{exam?.title || $t("grading.header.examFallback")}</h1>
        <span class="text-xs text-muted">
          {exam?.testart || $t("grading.header.examTypeFallback")} • {$t("grading.header.classLabel")} {(exam ? examCourse(exam) : "") || "-"} • {$t("grading.header.subjectLabel")} {exam?.fach || "-"}
        </span>
      </div>
      <!-- A pass shows them in its lead, beside the parts switch. -->
      <div class="flex shrink-0 items-center gap-3"><GradingViewSwitches /></div>
    {/if}
  </div>

  <div class="flex shrink-0 items-center justify-center gap-1">
    <Button
      size="sm"
      variant="outlined"
      severity="secondary"
      iconOnly
      icon={faChevronLeft}
      disabled={currentIndex === 0}
      onClick={onPrev}
      title={$t("grading.actions.prevKey")}
      ariaLabel={$t("grading.actions.prev")}
    />
    <div class="flex items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface-raised px-3 py-0.5 text-xs">
      <span class="font-semibold text-content">{$t(unit ? "grading.pass.studentOf" : "grading.header.anonymousStudent", { index: currentIndex + 1, total: submissionsLength })}</span>
      <InfoTip text={$t("help.tips.blindGrading")} topic="grading" />
      <span class="rounded-sm bg-surface-sunken px-1.5 py-0.5 font-mono text-xs text-muted" title={displayId}>
        {$t("grading.header.idPrefix")}{displayId.length > 10 ? `${displayId.substring(0, 10)}…` : displayId || "–"}
      </span>
      {#if versionLabel}
        <Badge severity="info" size="xs">{$t("versions.badge", { label: versionLabel })}</Badge>
      {/if}
    </div>
    {#if score}
      <div class="ml-2 min-w-0 max-w-96">{@render score()}</div>
    {/if}
    {#if next}
      {@render next()}
    {:else}
      <Button
        size="sm"
        variant="outlined"
        severity="secondary"
        iconOnly
        icon={faChevronRight}
        onClick={onNext}
        title={$t("grading.actions.nextKey")}
        ariaLabel={$t("grading.actions.next")}
      />
    {/if}
    {#if onNextUngraded}
      <Button
        size="sm"
        variant="outlined"
        severity="secondary"
        icon={faForwardFast}
        disabled={nextUngradedDisabled}
        onClick={onNextUngraded}
        title={nextUngradedDisabled ? $t("grading.actions.noMoreUngraded") : $t("grading.actions.nextUngraded")}
        ariaLabel={$t("grading.actions.nextUngraded")}
      ><span class="hidden lg:inline">{$t("grading.actions.nextUngraded")}</span></Button>
    {/if}
    <SaveStatus status={saveStatus} />
  </div>

  <div class="flex flex-wrap items-center gap-2">
    {#if calculatedGrade}
      <Badge severity="info">
        {$t("grading.header.gradeLabel")}
        <strong class="mx-1 text-base">{calculatedGrade.grade}</strong>
        ({gradeLabelText(calculatedGrade.label, $t)})
      </Badge>
    {/if}
  </div>
</div>
{@render note?.()}
