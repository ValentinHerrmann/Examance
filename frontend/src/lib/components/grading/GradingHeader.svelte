<script lang="ts">
  import type { ExamRecord, SubmissionRecord } from "#lib/db/schema";
  import { examCourse } from "#lib/utils/examLabel";
  import { t } from "#lib/i18n";
  import { faArrowLeft, faArrowRight } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Button, SaveStatus } from "#lib/components/ui";
  import type { AutosaveStatus } from "#lib/utils/autosave";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { joinKey } from "#lib/crypto/pseudonymKey";
  import { untrack } from "svelte";
  import { gradeHref } from "#lib/utils/links";
  import { findVersion, hasSeveralVersions } from "#lib/exam/versions";
  import type { PassUnit } from "#lib/grading/exercisePass";

  interface Props {
    examId: string;
    exam: ExamRecord | null;
    currentIndex: number;
    submissionsLength: number;
    currentSub: SubmissionRecord | undefined;
    calculatedGrade: { grade: string; label: string } | null;
    /** The autosave's state, next to the student it belongs to (issue #233). */
    saveStatus: AutosaveStatus;
    /** An exercise pass (issue #236): the position counts the pass's students, and the back link goes to the grading start page. */
    unit?: PassUnit | null;
    /** Student switches; persistence and navigation stay route-owned (issue #330: the arrows sit at the student, not in the score card). */
    onPrev: () => void;
    onNext: () => void;
  }

  let {
    examId,
    exam,
    currentIndex,
    submissionsLength,
    currentSub,
    calculatedGrade,
    saveStatus,
    unit = null,
    onPrev,
    onNext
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
  class="z-10 flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-surface-sunken px-3 py-1 lg:flex-nowrap lg:py-0"
>
  <div class="flex min-w-0 items-center gap-3">
    <Button
      href={unit ? gradeHref(examId) : `/exam/${examId}`}
      size="sm"
      variant="outlined"
      severity="secondary"
      icon={faArrowLeft}
      title={unit ? $t("grading.pass.backTitle") : $t("grading.header.backToExamTitle")}
    >{unit ? $t("grading.pass.back") : $t("grading.header.backToExam")}</Button>
    <div class="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
      <h1 class="m-0 min-w-0 overflow-hidden text-ellipsis text-base font-semibold text-content">{exam?.title || $t("grading.header.examFallback")}</h1>
      <span class="text-xs text-muted">
        {exam?.testart || "Kurzarbeit"} • {$t("grading.header.classLabel")} {(exam ? examCourse(exam) : "") || "-"} • {$t("grading.header.subjectLabel")} {exam?.fach || "-"}
      </span>
    </div>
  </div>

  <div class="flex min-w-0 items-center justify-center gap-1">
    <Button
      size="sm"
      variant="outlined"
      severity="secondary"
      iconOnly
      icon={faArrowLeft}
      disabled={currentIndex === 0}
      onClick={onPrev}
      title={$t("grading.actions.prev")}
      ariaLabel={$t("grading.actions.prev")}
    />
    <div class="flex min-w-0 items-center gap-2 rounded-full border border-line bg-surface-raised px-3 py-0.5 text-xs">
      <span class="font-semibold text-content">{$t(unit ? "grading.pass.studentOf" : "grading.header.anonymousStudent", { index: currentIndex + 1, total: submissionsLength })}</span>
      <InfoTip text={$t("help.tips.blindGrading")} topic="grading" />
      <span class="rounded-sm bg-surface-sunken px-1.5 py-0.5 font-mono text-xs text-muted" title={displayId}>
        {$t("grading.header.idPrefix")}{displayId.substring(0, 10)}...
      </span>
      {#if versionLabel}
        <Badge severity="info" size="xs">{$t("versions.badge", { label: versionLabel })}</Badge>
      {/if}
    </div>
    <Button
      size="sm"
      variant="outlined"
      severity="secondary"
      iconOnly
      icon={faArrowRight}
      onClick={onNext}
      title={$t("grading.actions.next")}
      ariaLabel={$t("grading.actions.next")}
    />
    <SaveStatus status={saveStatus} />
  </div>

  <div class="flex flex-wrap items-center gap-2">
    {#if calculatedGrade}
      <Badge severity="info">
        {$t("grading.header.gradeLabel")}
        <strong class="mx-1 text-base">{calculatedGrade.grade}</strong>
        ({calculatedGrade.label})
      </Badge>
    {/if}
  </div>
</div>
