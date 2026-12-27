<script lang="ts" module>
  import type { ExamRecord } from "#lib/db/schema";
  import type { ExamSyncStatus } from "#lib/api/examSharing";

  /** The exam rows' sharing actions and badges (issue #251); absent while the account may not share. */
  export interface ExamListSharing {
    /** False while sharing is paused: "Share…" is hidden, stopping stays. */
    canShare: boolean;
    syncOf: (examId: string) => ExamSyncStatus | undefined;
    onShare: (exam: ExamRecord, shared: boolean) => void;
    onUpdate: (exam: ExamRecord) => void;
    /** Propose the fork's changes to the original's author; without it the button stays hidden. */
    onPropose?: (exam: ExamRecord) => void;
    onUnlink: (exam: ExamRecord) => void;
    /** Pending proposals about the exam; the tag opens the Proposals tab for it. */
    pendingOf?: (examId: string) => number;
    onOpenProposals?: (exam: ExamRecord) => void;
  }
</script>

<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  import LazyExerciseEditorModal from "#lib/components/exercises/LazyExerciseEditorModal.svelte";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { hasSeveralVersions, versionsOf } from "#lib/exam/versions";
  import type { LazyEntry } from "#lib/utils/lazyMap";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { EXAM_STEPS, examStepHref, type ExamStep } from "#lib/exam/steps";
  import ExamStepLinks from "#lib/components/exam/ExamStepLinks.svelte";
  import { continueStep, examProgress, type ExamProgress } from "#lib/exam/examProgress";
  import { titleStates } from "#lib/utils/examLabel";
  import type { ExamStats } from "#lib/utils/examStats";
  import { faCodeBranch, faCodePullRequest, faEye, faShareNodes } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Button, Card, CollapsibleSection, EmptyState, ExpandableCard, Menu, MenuItem, actionIcons } from "#lib/components/ui";
  import FavoriteToggle from "#lib/components/common/FavoriteToggle.svelte";
  import { examDateUnclear, schoolYearLabel, sectionExams, type ListSection } from "#lib/utils/listSections";
  import { sectionOpenState, setSectionOpen } from "#lib/stores/listSections";
  import ExamSummary from "#lib/components/exam/ExamSummary.svelte";
  import SharingButtons from "#lib/components/sharing/SharingButtons.svelte";
  import type { ExamLogoPreview } from "#lib/latex/logo";


  interface Props {
    exams: ExamRecord[];
    examStatsMap: Map<string, ExamStats>;
    /** Students per exam; an exam without an entry has none, unless `statsKnown` is false. */
    studentCounts?: Map<string, number>;
    /** False when the submissions could not be read: the progress row then shows nothing it does not know. */
    statsKnown?: boolean;
    /** Lazily loaded per exam on first expand; absent = not requested yet. */
    exerciseMap?: Map<string, LazyEntry<ExerciseRecord[]>>;
    /** The header logo per exam, loaded on first expand like the exercises. */
    logoMap?: Map<string, LazyEntry<ExamLogoPreview>>;
    isLoading?: boolean;
    expandedExams?: { [examId: string]: boolean };
    onToggleExam: (examId: string) => void;
    onDelete: (exam: ExamRecord) => void;
    /** List selection (issue #261); without `onSelect` the cards have no checkbox. */
    isSelected?: (examId: string) => boolean;
    onSelect?: (examId: string, on: boolean) => void;
    onPreview: (exam: ExamRecord) => void;
    onExport: (exam: ExamRecord) => void;
    onDuplicate: (exam: ExamRecord) => void;
    /** An exercise was edited from its name; the expanded lists reload. */
    onExerciseSaved?: () => void;
    /** The exam currently being duplicated (its button shows a spinner). */
    duplicatingId?: string | null;
    /** Favorite and archive (issue #252). */
    onFavorite: (exam: ExamRecord, on: boolean) => void;
    onArchive: (exam: ExamRecord, on: boolean) => void;
    sharing?: ExamListSharing;
  }

  let {
    exams,
    examStatsMap,
    studentCounts = new Map(),
    statsKnown = true,
    exerciseMap = new Map(),
    logoMap = new Map(),
    isLoading = false,
    expandedExams = {},
    onToggleExam,
    onDelete,
    isSelected = () => false,
    onSelect,
    onPreview,
    onExport,
    onDuplicate,
    onExerciseSaved,
    duplicatingId = null,
    onFavorite,
    onArchive,
    sharing,
  }: Props = $props();

  let sections = $derived(sectionExams(exams));
  const openKey = (section: ListSection<ExamRecord>) => `exams:${section.key}`;
  const isOpen = (section: ListSection<ExamRecord>) => $sectionOpenState[openKey(section)] ?? section.defaultOpen;
  function sectionTitle(section: ListSection<ExamRecord>): string {
    if (section.kind === "year") return $t("common.listSections.schoolYear", { year: schoolYearLabel(section.year!) });
    if (section.kind === "favorites") return $t("common.listSections.favorites");
    if (section.kind === "unclear") return $t("common.listSections.unclear");
    return section.kind === "archive" ? $t("common.listSections.archive") : $t("common.listSections.all");
  }

  const previewPill = "rounded-xl border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted";
  let editEx = $state.raw<ExerciseRecord | null>(null);

  // The same cheap statuses as the exam sidebar (issue #212); exercises are known once the card was expanded.
  function progressOf(exam: ExamRecord): ExamProgress {
    const stats = examStatsMap.get(exam.id);
    const exercises = exerciseMap.get(exam.id);
    return examProgress({
      exerciseCount: exercises?.status === "ready" ? exercises.value.length : undefined,
      studentCount: statsKnown ? (studentCounts.get(exam.id) ?? 0) : undefined,
      submissionCount: statsKnown ? (stats?.submissionCount ?? 0) : undefined,
      gradedCount: statsKnown ? (stats?.count ?? 0) : undefined,
    });
  }
  const stepEntry = (step: ExamStep) => EXAM_STEPS.find((s) => s.step === step)!;
</script>

{#if isLoading}
  <div class="p-12 text-center text-muted">{$t("dashboard.examList.loading")}</div>
{:else if exams.length === 0}
  <Card>
    <EmptyState title={$t("dashboard.examList.noResults")} />
  </Card>
{:else}
  <div class="flex flex-col gap-4 xl:gap-6">
    {#each sections as section (section.key)}
      <CollapsibleSection title={sectionTitle(section)} count={section.items.length} open={isOpen(section)} onToggle={(open) => setSectionOpen(openKey(section), open)}>
        {#each section.items as exam (exam.id)}
          {@render card(exam)}
        {/each}
      </CollapsibleSection>
    {/each}
  </div>
{/if}

{#snippet datePill(exam: ExamRecord)}
  <span class={previewPill}>{exam.datum || $fmt.date(exam.createdAt ?? "")}</span>
{/snippet}

{#snippet card(exam: ExamRecord)}
      {#snippet preview()}{@render datePill(exam)}{/snippet}
      {@const stats = examStatsMap.get(exam.id)}
      {@const isExpanded = !!expandedExams[exam.id]}
      <ExpandableCard
        title={exam.title || $t("dashboard.examList.untitledExam")}
        expanded={isExpanded}
        onToggle={() => onToggleExam(exam.id)}
        selected={isSelected(exam.id)}
        onSelect={onSelect ? (on) => onSelect(exam.id, on) : undefined}
        preview={(exam.datum || exam.createdAt) && !titleStates(exam, exam.datum) ? preview : undefined}
      >
        {#snippet badges()}
          <ExamSummary {exam} {stats} part="badges" />
          {#if hasSeveralVersions(exam)}
            <Badge severity="secondary">{$t("dashboard.examList.versionsCount", { count: versionsOf(exam).length })}</Badge>
          {/if}
          {#if sharing && exam.isShared}
            <Badge severity="info" icon={faShareNodes} title={$t("examSharing.sharedBadgeTitle")}>{$t("examSharing.sharedBadge")}</Badge>
          {/if}
          {#if sharing && exam.copiedFromExamId}
            <Badge icon={faCodeBranch} title={$t("examSharing.forkTitle")}>{$t("forks.fork")}</Badge>
            {#if sharing.syncOf(exam.id)?.state === "update_available"}
              <Badge severity="warning">{$t("examSharing.updateBadge")}</Badge>
            {/if}
          {/if}
          {#if examDateUnclear(exam)}
            <Badge severity="warning" title={$t("exam.metadataEditor.datumUnclear")}>{$t("common.listSections.unclearBadge")}</Badge>
          {/if}
        {/snippet}

        {#snippet actions()}
          <FavoriteToggle favorite={!!exam.isFavorite} onToggle={(on) => onFavorite(exam, on)} />
          {@const proposals = sharing?.pendingOf?.(exam.id) ?? 0}
          {#if proposals > 0 && sharing?.onOpenProposals}
            <Button variant="outlined" severity="warning" size="sm" icon={faCodePullRequest} onClick={() => sharing.onOpenProposals?.(exam)}
            >{$t("exercises.contributions.tagIncoming", { count: proposals })}</Button>
          {/if}
        {/snippet}

        {#snippet body()}
          <ExamSummary
            {exam}
            exercises={exerciseMap.get(exam.id)}
            logo={logoMap.get(exam.id)}
            onOpenExercise={(ex) => (editEx = ex)}
          >
            {#snippet actions()}
              {@const progress = progressOf(exam)}
              {@const next = continueStep(progress, exam.digitalGrading, $moduleOn)}
              <ExamStepLinks examId={exam.id} {progress} digitalGrading={exam.digitalGrading} />
              <Button href={examStepHref(exam.id, next)} size="sm" iconRight={actionIcons.next}>
                {$t("exam.flow.continue", { step: $t(stepEntry(next).labelKey) })}
              </Button>
            {/snippet}
          </ExamSummary>
        {/snippet}

        {#snippet footer()}
          <Button href="/exam/{exam.id}" variant="outlined" severity="secondary" size="sm">{$t("dashboard.examList.openExam")}</Button>
          <Button variant="outlined" severity="secondary" size="sm" icon={faEye} onClick={() => onPreview(exam)}>{$t("common.preview")}</Button>
          {#if sharing}
            {@const sync = sharing.syncOf(exam.id)}
            <SharingButtons
              shared={!!exam.isShared}
              sharingEnabled
              canShare={sharing.canShare}
              isFork={!!exam.copiedFromExamId}
              sync={sync?.state}
              proposable={sync?.proposable}
              onShare={() => sharing.onShare(exam, !exam.isShared)}
              onUpdate={() => sharing.onUpdate(exam)}
              onPropose={sharing.onPropose ? () => sharing.onPropose?.(exam) : undefined}
              onUnlink={() => sharing.onUnlink(exam)}
            />
          {/if}
          <Menu label={$t("exam.overview.more")} icon={actionIcons.more} align="end">
            {#snippet children({ close })}
              <MenuItem icon={actionIcons.export} onSelect={() => { close(); onExport(exam); }}>{$t("exam.overview.backup")}</MenuItem>
              <MenuItem icon={actionIcons.duplicate} disabled={!!duplicatingId} onSelect={() => { close(); onDuplicate(exam); }}>
                {duplicatingId === exam.id ? $t("dashboard.examList.duplicating") : $t("common.duplicate")}
              </MenuItem>
              <MenuItem icon={exam.archivedAt ? actionIcons.unarchive : actionIcons.archive} onSelect={() => { close(); onArchive(exam, !exam.archivedAt); }}>
                {exam.archivedAt ? $t("common.listSections.unarchiveItem") : $t("common.listSections.archiveItem")}
              </MenuItem>
              <MenuItem icon={actionIcons.delete} danger onSelect={() => { close(); onDelete(exam); }}>{$t("common.delete")}</MenuItem>
            {/snippet}
          </Menu>
        {/snippet}
      </ExpandableCard>
{/snippet}

{#if editEx}
  <LazyExerciseEditorModal exercise={editEx} onClose={() => (editEx = null)} onSave={() => onExerciseSaved?.()} />
{/if}
