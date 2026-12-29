<script lang="ts">
  import type { ExamRecord, SubmissionRecord } from "#lib/db/schema";
  import { examCourse, titleStates } from "#lib/utils/examLabel";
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
    /** The autosave's state, next to the student it belongs to (issue #233). */
    saveStatus: AutosaveStatus;
    /** An exercise pass (issue #236): the position counts the pass's students. */
    unit?: PassUnit | null;
    /** Where the back link goes: the grading start page, or for an objection pass the Objections tab. */
    backHref: string;
    /** A pass's own part of the row (exercise, parts switch, AI note) in place of the exam's name. */
    lead?: Snippet;
    /** A pass's main button (Confirm and next / Next) in place of the next arrow. */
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

  // The title says most of it; the grade stands in the score card.
  let facts = $derived.by(() => {
    if (!exam) return [];
    const course = examCourse(exam);
    return [
      titleStates(exam, exam.testart) ? "" : exam.testart,
      !course || titleStates(exam, course) ? "" : `${$t("grading.header.classLabel")} ${course}`,
      !exam.fach || titleStates(exam, exam.fach) ? "" : `${$t("grading.header.subjectLabel")} ${exam.fach}`
    ].filter(Boolean);
  });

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
  class="z-10 flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-surface-bar px-3 py-1 {lead ? '' : 'lg:flex-nowrap lg:py-0'}"
>
  <div class="flex min-w-0 items-center gap-3 {lead ? '' : 'w-full flex-wrap gap-y-1 sm:w-auto sm:flex-nowrap'}">
    <Button
      href={backHref}
      size="sm"
      variant="outlined"
      severity="secondary"
      icon={faArrowLeft}
      class="pointer-coarse:min-w-11"
      title={$t("grading.pass.backTitle")}
    ><span class="sr-only sm:not-sr-only">{$t("grading.pass.back")}</span></Button>
    {#if lead}
      {@render lead()}
    {:else}
      <!-- A long title takes its own line on phones and two short lines in the bar's height from `sm`, so it stays readable. -->
      <div class="order-last line-clamp-2 min-w-0 basis-full text-sm leading-tight wrap-anywhere sm:order-none sm:flex-1 sm:basis-0 2xl:text-base 2xl:leading-tight" title={[exam?.title, ...facts].filter(Boolean).join(" • ") || undefined}>
        <h1 class="m-0 inline text-[length:inherit] font-semibold text-content">{exam?.title || $t("grading.header.examFallback")}</h1>
        {#if facts.length}<span class="ml-1 text-xs text-muted">{facts.join(" • ")}</span>{/if}
      </div>
      <!-- A pass shows them in its lead, beside the parts switch. -->
      <div class="flex shrink-0 items-center gap-3"><GradingViewSwitches /></div>
    {/if}
  </div>

  <div class="flex min-w-0 items-center justify-center gap-1 {score || next ? 'shrink-0' : 'w-full sm:w-auto sm:shrink-0 lg:mx-auto'}">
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
    <!-- Below `xl` the ID stands under the anonymous number, so the row fits and leaves room for the title. -->
    <div class="flex min-w-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface-raised px-3 py-0.5 text-xs">
      <div class="min-w-0 leading-tight whitespace-normal sm:whitespace-nowrap xl:contents">
      <span class="font-semibold text-content">{$t(unit ? "grading.pass.studentOf" : "grading.header.anonymousStudent", { index: currentIndex + 1, total: submissionsLength })}</span>
      <span class="font-mono text-xs whitespace-nowrap text-muted sm:block xl:order-1 xl:rounded-sm xl:bg-surface-sunken xl:px-1.5 xl:py-0.5" title={displayId}>
        {$t("grading.header.idPrefix")}{displayId.length > 10 ? `${displayId.substring(0, 10)}…` : displayId || "–"}
      </span>
      </div>
      <InfoTip text={$t("help.tips.blindGrading")} topic="grading" />
      {#if versionLabel}
        <Badge size="xs" class="sm:order-2">{$t("versions.badge", { label: versionLabel })}</Badge>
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
        class="pointer-coarse:min-w-11"
        disabled={nextUngradedDisabled}
        onClick={onNextUngraded}
        title={nextUngradedDisabled ? $t("grading.actions.noMoreUngraded") : $t("grading.actions.nextUngraded")}
        ariaLabel={$t("grading.actions.nextUngraded")}
      ><span class="hidden xl:inline">{$t("grading.actions.nextUngraded")}</span></Button>
    {/if}
    <SaveStatus status={saveStatus} />
  </div>
</div>
{@render note?.()}
