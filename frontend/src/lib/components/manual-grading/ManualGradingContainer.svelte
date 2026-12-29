<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import { faClipboard, faPen, faUser } from "@fortawesome/free-solid-svg-icons";
  import { Alert, Button, Card, Tabs } from "#lib/components/ui";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { filledButton } from "#lib/exam/examProgress";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { sessionStore } from "#lib/stores/session";
  import {
    loadExamEncrypted,
    loadExamExercisesEncrypted,
  } from "#lib/db/dbEncryption";
  import { scoreRepository } from "#lib/repositories/scoreRepository";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import type {
    ExamRecord,
    ExerciseRecord,
    StudentRecord,
    SubmissionRecord,
  } from "#lib/db/schema";
  import ScoreGrid from "./ScoreGrid.svelte";
  import PasteImportModal from "./PasteImportModal.svelte";
  import { t } from "#lib/i18n";
  import { goto } from "$app/navigation";
  import { studentsHref } from "#lib/utils/links";
  import { buildSubmissionMap } from "#lib/utils/studentLookup";
  import { manualVersionGroups, type ManualVersionGroup } from "#lib/grading/manualVersionGroups";
  import { exercisesForSubmission, uniqueExercises } from "#lib/exam/versions";
  import { mcOwnedExerciseIds } from "#lib/grading/mcBoxOptions";

  interface Props {
    examId: string;
  }

  let { examId }: Props = $props();

  let activeTab: "exercise-first" | "student-first" = $state("exercise-first");
  let showImportModal = $state(false);
  let loading = $state(true);
  // Grids treat a missing score as ungraded and delete it on save, so none renders after a failed load.
  let loadError = $state("");

  // Raw: these records go to repositories, and children mutate them in place before `onScoresChanged`.
  let exam: ExamRecord | null = $state.raw(null);
  let exercises: ExerciseRecord[] = $state.raw([]);
  let students: StudentRecord[] = $state.raw([]);
  let submissions: SubmissionRecord[] = $state.raw([]);
  let scoresMap: Map<string, Record<string, number | null>> = $state.raw(new Map());
  /** Per submission, the MC scores the MC check owns: read-only here and skipped by the paste import (#461). */
  let mcOwned: Map<string, Set<string>> = $state.raw(new Map());
  /** One grid per exam version with students (issues #339, #348); a single group without a header otherwise. */
  let groups: ManualVersionGroup[] = $state.raw([]);
  let pasteColumns = $derived(uniqueExercises(exercises));
  const exercisesOfSubmission = (sub: SubmissionRecord) => (exam ? exercisesForSubmission(exercises, exam, sub) : pasteColumns);

  onMount(async () => {
    await refreshAllData();
  });

  /** Every listed student has points: only then is typing or importing them over. */
  let allGraded = $state(false);
  let filled = $derived(filledButton("manual", { loaded: !loading, status: loadError ? undefined : { done: allGraded } }));

  // Loading state only on the first load: hiding the grid on a refresh remounts it and resets its tab/student.
  let loaded = false;
  // Blur and change both save, so refreshes overlap; only the newest may write.
  let refreshSeq = 0;

  async function refreshAllData() {
    const seq = ++refreshSeq;
    if (!loaded) loading = true;
    const key = get(sessionStore).sessionKey;
    try {
      const nextExam = (await loadExamEncrypted(examId, key)) || null;
      const exList = await loadExamExercisesEncrypted(examId, key);
      const nextExercises = exList.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
      const nextStudents = await studentRepository.getByExamId(examId, key);
      const nextSubmissions = await submissionRepository.getByExamId(examId, key);

      // One request for the whole exam instead of one per submission, to avoid an N+1 over the network in server mode.
      const allScores = await scoreRepository.getByExamId(examId, key);
      const scoresBySubmission = new Map<string, typeof allScores>();
      for (const s of allScores) {
        const bucket = scoresBySubmission.get(s.submissionId);
        if (bucket) bucket.push(s);
        else scoresBySubmission.set(s.submissionId, [s]);
      }

      const newMcOwned = new Map<string, Set<string>>();
      for (const [subId, rows] of scoresBySubmission) {
        const owned = mcOwnedExerciseIds(nextExercises, rows);
        if (owned.size) newMcOwned.set(subId, owned);
      }
      const newScoresMap = new Map<string, Record<string, number | null>>();
      for (const sub of nextSubmissions) {
        const mapForSub: Record<string, number | null> = {};
        for (const ex of nextExercises) {
          mapForSub[ex.id] = null;
        }
        for (const s of scoresBySubmission.get(sub.id) ?? []) {
          if (s.exerciseId && typeof s.score === "number" && !isNaN(s.score)) {
            mapForSub[s.exerciseId] = s.score;
          }
        }
        newScoresMap.set(sub.id, mapForSub);
      }
      const submissionMap = await buildSubmissionMap(nextSubmissions, nextStudents);
      const nextGroups = manualVersionGroups(nextExam, nextExercises, nextStudents, submissionMap);
      if (seq !== refreshSeq) return;
      groups = nextGroups;
      allGraded = nextStudents.length > 0 && nextStudents.every((st) => Number.isFinite(submissionMap.get(st.pseudonymHmac)?.totalScore));
      exam = nextExam;
      exercises = nextExercises;
      students = nextStudents;
      submissions = nextSubmissions;
      scoresMap = newScoresMap;
      mcOwned = newMcOwned;
      loadError = "";
      loaded = true;
    } catch (err) {
      if (seq !== refreshSeq) return;
      console.error("Failed to load manual grading data:", err);
      loadError = errorText(err);
    } finally {
      if (seq === refreshSeq) loading = false;
    }
  }

  function onTabChange(id: string) {
    activeTab = id as typeof activeTab;
  }

  // Students are added on the Students page.
  function openRoster() {
    void goto(studentsHref(examId));
  }

  async function handleDataChanged() {
    await refreshAllData();
  }
</script>

<div class="flex min-w-0 flex-col gap-4">
  <ExamPageHeader
    {examId}
    step="manual"
    title={$t("grading.manual.container.title")}
    hint={$t("grading.manual.container.subtitle")}
    taskOpen={filled !== "next"}
  >
    {#snippet actions()}
      <Button variant={filled === "import" ? "solid" : "outlined"} icon={faClipboard} onClick={() => (showImportModal = true)}>
        {$t("grading.manual.container.importButton")}
      </Button>
    {/snippet}
  </ExamPageHeader>

  <Tabs
    items={[
      { id: "exercise-first", label: $t("grading.manual.container.tabExerciseFirst"), icon: faPen },
      { id: "student-first", label: $t("grading.manual.container.tabStudentFirst"), icon: faUser },
    ]}
    value={activeTab}
    onChange={onTabChange}
  />

  <Card class="min-h-96">
    {#if loading}
      <div class="flex min-h-60 items-center justify-center text-muted">{$t("grading.manual.container.loading")}</div>
    {:else if loadError}
      <Alert severity="danger">
        {$t("grading.manual.container.loadFailed", { message: loadError })}
        {#snippet actions()}
          <Button variant="outlined" severity="danger" size="sm" onClick={refreshAllData}>{$t("common.retry")}</Button>
        {/snippet}
      </Alert>
    {:else if groups.length === 0}
      <!-- An exam with several versions and no students yet: the grid's own empty state. -->
      <ScoreGrid orientation={activeTab === "student-first" ? "students" : "exercises"} {examId} {submissions} {scoresMap} onOpenRoster={openRoster} />
    {:else}
      <!-- Keyed by tab: each direction starts fresh, as two separate grids did. -->
      {#key activeTab}
      <div class="flex min-w-0 flex-col gap-8">
        {#each groups as group (group.version?.id ?? "")}
          <section class="flex min-w-0 flex-col gap-3">
            {#if group.version}
              <h2 class="m-0 text-lg font-semibold text-content">
                {$t(group.version.kind === "retake" ? "versions.retake" : "versions.group", { label: group.version.label })}
              </h2>
            {/if}
            <ScoreGrid
              orientation={activeTab === "student-first" ? "students" : "exercises"}
              {exam}
              {examId}
              exercises={group.exercises}
              students={group.students}
              {submissions}
              {scoresMap}
              {mcOwned}
              onScoresChanged={handleDataChanged}
              onOpenRoster={openRoster}
            />
          </section>
        {/each}
      </div>
      {/key}
    {/if}
  </Card>
</div>

{#if showImportModal}
  <PasteImportModal
    {examId}
    exercises={pasteColumns}
    exercisesOf={exercisesOfSubmission}
    {students}
    {submissions}
    {mcOwned}
    onClose={() => (showImportModal = false)}
    onImportComplete={async () => {
      showImportModal = false;
      await handleDataChanged();
    }}
  />
{/if}
