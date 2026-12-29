<script lang="ts">
  import ResultsOnlyNotice from "#lib/components/exam/ResultsOnlyNotice.svelte";
  import { errorText } from "#lib/utils/errorText";
  // The Exam step (issue #212): arrange exercises and MC groups and check them in the preview, on one page; the look of the sheet is the Layout step (issue #272).
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { get } from "svelte/store";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { askToShareAdded } from "#lib/exercise-library/askToShare";
  import { db } from "#lib/db/db";
  import type { ExamRecord, ExamVersion, ExamVersionKind, ExerciseRecord } from "#lib/db/schema";
  import type { McGroup } from "#lib/db/dbEncryption";
  import { loadExamCompileContext } from "#lib/grading/omrTemplatePrep";
  import type { ExamItemRef } from "#lib/exam/examContext";
  import { togglePageBreak } from "#lib/exam/pageBreaks";
  import { computeExamItems } from "#lib/exam/examItems";
  import { bindVersion, defaultVersion, findVersion, newVersion, nextGroupLabel, nextRetakeLabel, versionIdOf, versionsOf, type VersionContent } from "#lib/exam/versions";
  import { buildExamLinkPayload, deriveVersion, splitByVersion } from "#lib/exam/versionContent";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import CreateRetakeDialog from "#lib/components/students/CreateRetakeDialog.svelte";
  import VersionTabs from "#lib/components/exam/VersionTabs.svelte";
  import VersionStructureNotice from "#lib/components/exam/VersionStructureNotice.svelte";
  import { loadExamData, loadLibraryExercises, type ExamLoadTarget } from "#lib/exam/loadExam";
  import { api } from "#lib/api/client";
  import { sessionStore, awaitSessionReady } from "#lib/stores/session";
  import { minWidth } from "#lib/stores/viewport";
  import { takeUrlParam } from "#lib/utils/urlToken";
  import ExerciseList from "#lib/components/exam/ExerciseList.svelte";
  import ExamExercisePicker from "#lib/components/exam/ExamExercisePicker.svelte";
  import ExamPreviewPanel from "#lib/components/exam/ExamPreviewPanel.svelte";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { filledButton } from "#lib/exam/examProgress";
  import ExerciseEditorModal from "#lib/components/ExerciseEditorModal.svelte";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, ConfirmDialog, Field, PageShell, Tabs, TextInput } from "#lib/components/ui";
  import { createAutosave } from "#lib/utils/autosave";
  import { faEye, faLayerGroup } from "@fortawesome/free-solid-svg-icons";
  import { actionIcons } from "#lib/components/ui";

  let examId = $derived(page.params.id || "");

  // Raw: these records go to Dexie, encryption, the API and buildExamLinkPayload(); update immutably.
  let exam: ExamRecord | null = $state.raw(null);
  let exercises: ExerciseRecord[] = $state.raw([]);
  let libraryExercises: ExerciseRecord[] = $state.raw([]);
  let mcGroups: McGroup[] = $state.raw([]);
  let examItems: ExamItemRef[] = $state.raw([]);
  let errorMsg = $state("");
  let isLocalFallback = $state(false);
  let loaded = $state(false);
  // Bumped by every edit that changes the printed exam; the preview panel marks itself outdated.
  let layoutVersion = $state(0);
  // Every version's content (issues #339, #348); `exercises`/`mcGroups`/`examItems` hold the active one's while it is edited.
  let versionContents: Map<string, VersionContent> = $state.raw(new Map());
  let activeVersionId = $state("");
  let versionNotice = $state("");
  let versionError = $state("");
  let removingVersion = $state(false);
  /** Exercises linked when last loaded or saved: a newly linked one in a shared exam gets the share question (issue #251). */
  let linkedIds = new Set<string>();
  let boundExam = $derived(exam ? bindVersion(exam, activeVersionId) : null);

  // Wide screens show the preview next to the editor; narrow ones get it as a third tab.
  const isXl = minWidth("xl", true);
  type ContentTab = "exercises" | "preview";
  let tab = $state<ContentTab>("exercises");
  let shownTab: ContentTab = $derived(tab === "preview" && $isXl ? "exercises" : tab);

  // Only the newest loadExam() run may write: interleaved runs each delete and re-write this exam's examMcGroups/examExercises rows, which left the local MC groups empty.
  let loadSeq = 0;

  // Every version's links land here, never in the rendered lists: an exercise in A and B would repeat its key (each_key_duplicate); adoptVersions() splits them.
  let loadedLinks: { exercises: ExerciseRecord[]; mcGroups: McGroup[] } = { exercises: [], mcGroups: [] };
  // loadExamData() writes the exam straight into the page state, so a load that fails midway keeps what it had set.
  const loadTarget: ExamLoadTarget = {
    get exam() { return exam; },
    set exam(value) { exam = value; },
    get allExercises() { return loadedLinks.exercises; },
    set allExercises(value) { loadedLinks = { ...loadedLinks, exercises: value }; },
    get allMcGroups() { return loadedLinks.mcGroups; },
    set allMcGroups(value) { loadedLinks = { ...loadedLinks, mcGroups: value }; },
    get isLocalFallback() { return isLocalFallback; },
    set isLocalFallback(value) { isLocalFallback = value; },
    get errorMsg() { return errorMsg; },
    set errorMsg(value) { errorMsg = value; },
  };

  async function loadExam(id: string) {
    await awaitSessionReady();
    const seq = ++loadSeq;
    const isStale = () => seq !== loadSeq;
    const key = get(sessionStore).sessionKey;
    try {
      if (!(await loadExamData(id, { key, isStale }, loadTarget))) return;
      if (exam) adoptVersions(exam, loadedLinks.exercises, loadedLinks.mcGroups, page.url.searchParams.get("v"));
      const library = await loadLibraryExercises(key);
      if (library) libraryExercises = library;
      if (!isStale()) loaded = true;
    } catch (err) {
      console.error("Failed to load exam from DB:", err);
      // Without a message the preview would spin forever.
      if (!isStale()) errorMsg = translate("exam.page.examLoadFailed", { message: errorText(err) });
    }
  }

  /** Reloads exercises and MC groups: they may have been edited elsewhere (another tab, the library) since this page loaded, and compiling the old copies would just hit the compile cache again (issue #135). */
  async function refreshExamSources() {
    if (!exam) return;
    // A link edit that is waiting or failed to save would be replaced by the server's older links: save it first, and keep it on a failure. Without one, nothing is written: this page's list may be the older one.
    await linksSave.flushUnsaved();
    // Still busy: the save failed and an edit made during it waits for the retry.
    if (linksSave.busy || get(linksSave).state === "error") return;
    const edits = linkEdits;
    const ctx = await loadExamCompileContext(exam.id, get(sessionStore).sessionKey);
    // An edit made during the reload is newer than its answer.
    if (!ctx || linkEdits !== edits) return;
    exam = ctx.exam;
    adoptVersions(ctx.exam, ctx.allExercises ?? ctx.exercises, ctx.allMcGroups ?? ctx.mcGroups, activeVersionId);
    libraryExercises = ctx.libraryExercises;
  }

  /** Splits freshly loaded links by version and shows *preferred* (an id or label), else the active or the first version. */
  function adoptVersions(record: ExamRecord, allExercises: ExerciseRecord[], allGroups: McGroup[], preferred: string | null) {
    versionContents = splitByVersion(record, allExercises, allGroups);
    linkedIds = new Set(allExercises.map((ex) => ex.id));
    const wanted = preferred || activeVersionId;
    showVersion(findVersion(record, wanted).id);
  }

  function showVersion(versionId: string) {
    const content = versionContents.get(versionId) ?? { exercises: [], mcGroups: [], items: [] };
    activeVersionId = versionId;
    exercises = content.exercises;
    mcGroups = content.mcGroups;
    examItems = content.items;
  }

  /** Keeps the active version's edits in `versionContents` before another version is shown or saved. */
  function stashActive() {
    if (!activeVersionId) return;
    versionContents = new Map(versionContents).set(activeVersionId, { exercises, mcGroups, items: getEffectiveExamItems() });
  }

  function switchVersion(versionId: string) {
    if (!exam || versionId === activeVersionId) return;
    stashActive();
    showVersion(versionId);
    versionNotice = "";
    versionError = "";
    const url = new URL(page.url.href);
    const version = findVersion(exam, versionId);
    if (version.id === defaultVersion(exam).id) url.searchParams.delete("v");
    else url.searchParams.set("v", version.label);
    // Kit's shallow routing: only the address bar changes; raw history calls conflict with its router.
    void goto(url, { state: page.state, shallow: true, replace: true });
    afterLayoutChange();
  }

  let retakeDialog: ReturnType<typeof CreateRetakeDialog> | undefined = $state();

  /** A new group, filled from the active version with other variants of equal points (issues #339, #348); a retake opens the shared dialog, which also assigns the students (#405). */
  async function addVersion(kind: ExamVersionKind) {
    if (!exam) return;
    if (kind === "retake") {
      // The dialog reads the saved links: flush the open edits first, and never open it on a failed save (the reload would drop them).
      await linksSave.flushUnsaved();
      const saved = get(linksSave);
      if (linksSave.busy || saved.state === "error") {
        versionError = saved.error || translate("exam.page.exerciseLinks.saveFailed");
        return;
      }
      await retakeDialog?.open(exam);
      return;
    }
    const version = newVersion(exam, kind);
    if (!version) return;
    stashActive();
    const source = versionContents.get(activeVersionId) ?? { exercises, mcGroups, items: examItems };
    const used = [...versionContents.values()].flatMap((c) => c.exercises.map((ex) => ex.id));
    const content = deriveVersion(source, version.id, libraryExercises, used);
    // Several versions are told apart only by their page codes; the server forces them on too.
    exam = { ...exam, versions: [...versionsOf(exam), version], pageCodes: true };
    versionContents = new Map(versionContents).set(version.id, content);
    switchVersion(version.id);
    versionNotice = translate("versions.added", { label: version.label });
    await saveExerciseLinks();
  }

  /** The dialog saved the retake and its students; reload and show it. */
  async function retakeCreated(version: ExamVersion) {
    await loadExam(examId);
    switchVersion(version.id);
  }

  /** Deletes the active version; only one without results (the server checks its own, hybrid results are counted here). */
  async function removeActiveVersion() {
    if (!exam) return;
    const version = findVersion(exam, activeVersionId);
    try {
      const subs = await submissionRepository.getByExamId(exam.id, get(sessionStore).sessionKey);
      if (subs.some((sub) => versionIdOf(sub, exam!) === version.id)) {
        versionError = translate("versions.removeHasResults", { label: version.label });
        return;
      }
    } catch (err) {
      versionError = errorText(err);
      return;
    }
    const rest = versionsOf(exam).filter((v) => v.id !== version.id);
    const contents = new Map(versionContents);
    contents.delete(version.id);
    exam = { ...exam, versions: rest };
    versionContents = contents;
    // The deleted version's edits must not be stashed back.
    activeVersionId = "";
    switchVersion(rest[0].id);
    await saveExerciseLinks();
  }

  async function setRetakeDate(value: string) {
    if (!exam) return;
    exam = { ...exam, versions: versionsOf(exam).map((v) => (v.id === activeVersionId ? { ...v, datum: value.trim() || null } : v)) };
    await saveExerciseLinks();
  }

  function afterLayoutChange() {
    layoutVersion++;
  }

  // Quick exercise editor (opened from exercise names and the library picker).
  let quickEditEx: ExerciseRecord | null = $state.raw(null);
  /** Where the editor's cursor starts: the place clicked in the preview (issue #347). */
  let quickEditCursor: { line: number; column: number } | null = $state.raw(null);
  let creatingExercise = $state(false);
  let picker: ReturnType<typeof ExamExercisePicker> | undefined = $state();

  /** Reload via loadExam so the junction fields (group, sub-index, order) stay intact; a new exercise from the library dialog joins the library list and the selection (M1). */
  async function handleEditorSaved({ exercise }: { exercise: ExerciseRecord }) {
    // An edited exercise changes the printed exam: the preview must turn outdated like after any other edit.
    if (!creatingExercise) {
      await loadExam(examId);
      afterLayoutChange();
      return;
    }
    creatingExercise = false;
    picker?.addCreatedExercise(exercise);
  }

  async function removeMcGroup(groupId: string) {
    mcGroups = mcGroups.filter((g) => g.id !== groupId);
    await saveExerciseLinks();
  }

  async function moveExamItem(index: number, direction: "up" | "down") {
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= examItems.length) return;
    const copy = [...examItems];
    [copy[index], copy[targetIdx]] = [copy[targetIdx], copy[index]];
    examItems = copy;
    await saveExerciseLinks();
  }

  /** A break belongs to the item id, so it follows the item through reordering; each version keeps its own. */
  async function toggleExamPageBreak(itemId: string) {
    if (!exam) return;
    exam = { ...exam, versions: versionsOf(exam).map((v) => (v.id === activeVersionId ? { ...v, pageBreaks: togglePageBreak(v.pageBreaks, itemId) } : v)) };
    await saveExerciseLinks();
  }

  async function removeExerciseLink(id: string) {
    exercises = exercises.filter((ex) => ex.id !== id);
    examItems = examItems.filter((item) => !(item.type === "exercise" && item.id === id));
    await saveExerciseLinks();
  }

  function getEffectiveExamItems(): ExamItemRef[] {
    return computeExamItems(examItems, exercises, mcGroups);
  }

  /** The Exercises tab saves at once; its header shows the status (issue #228). One save at a time, the next one with the newest links: overlapping PATCHes could land out of order and revert an edit (#458). */
  const linksSave = createAutosave({ run: writeExerciseLinks, message: () => translate("exam.page.exerciseLinks.saveFailed") });

  /** Counts link edits, so a reload that ran meanwhile knows its answer is older. */
  let linkEdits = 0;

  function saveExerciseLinks(): Promise<void> {
    linkEdits++;
    return linksSave.flush();
  }

  async function writeExerciseLinks() {
    if (!exam) return;
    const currentExamId = exam.id;
    stashActive();
    const { versions, body, mcGroupRecords, examExerciseRecords, items } = buildExamLinkPayload(exam, versionContents);
    exam = { ...exam, versions };
    examItems = items.get(activeVersionId) ?? examItems;

    try {
      // silentError: the failure shows in the tab's save status, and the global HTTP error modal on top of an autosave is pure noise.
      await api.patch(`/exams/${currentExamId}`, body, { silentError: true });
      // The local mirror follows the server only after it accepted the links, so a failed save leaves both on the old state (#458).
      try {
        // One transaction: this is a delete-then-reinsert of the exam's entire link set, and an interruption between the two would leave the exam with zero exercises and zero MC groups.
        await db.transaction("rw", [db.examExercises, db.examMcGroups], async () => {
          await db.examExercises.where("examId").equals(currentExamId).delete();
          await db.examExercises.bulkPut(examExerciseRecords);
          // Groups after the links: exam_exercises rows reference them.
          await db.examMcGroups.where("examId").equals(currentExamId).delete();
          if (mcGroupRecords.length > 0) await db.examMcGroups.bulkPut(mcGroupRecords);
        });
      } catch (err) {
        throw new Error("Failed to update local exercise links", { cause: err });
      }
      const added = examExerciseRecords.map((r) => r.exerciseId).filter((id) => !linkedIds.has(id));
      linkedIds = new Set(examExerciseRecords.map((r) => r.exerciseId));
      void askToShareAdded(exam?.isShared, [...new Set(added)]);
    } finally {
      afterLayoutChange();
      emitExamChanged(currentExamId);
    }
  }

  // Counted over every version, as the sidebar does; the page knows of an added exercise before the sidebar reloads.
  let hasExercises = $derived(exercises.length > 0 || [...versionContents].some(([id, content]) => id !== activeVersionId && content.exercises.length > 0));
  let filled = $derived(filledButton("content", { loaded: loaded || !!errorMsg, status: loaded ? { done: hasExercises } : undefined }));

  let tabItems = $derived([
    { id: "exercises", label: $t("exam.content.tabExercises"), icon: faLayerGroup, count: exercises.length || undefined },
    ...($isXl ? [] : [{ id: "preview", label: $t("exam.content.tabPreview"), icon: faEye }]),
  ]);
  let effectiveItems = $derived(computeExamItems(examItems, exercises, mcGroups));

  // Keeps examItems in step with exercises/mcGroups (drops vanished refs, appends new ones). Shares computeExamItems() with getEffectiveExamItems(), so rendered and stored order agree. Also tracks examItems; it only writes when the result differs, so it settles.
  $effect.pre(() => {
    const items = examItems;
    const nextItems = computeExamItems(items, exercises, mcGroups);
    if (nextItems.length !== items.length || nextItems.some((item, i) => item.id !== items[i]?.id)) {
      untrack(() => (examItems = nextItems));
    }
  });

  $effect.pre(() => {
    const id = examId;
    if (browser && id) {
      untrack(async () => {
        loaded = false;
        await loadExam(id);
        // A just-created exam ("New exam") opens with the library (M1).
        if (exam && takeUrlParam("library") === "open") await picker?.open();
      });
    }
  });
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="content" title={$t("exam.sidebar.content")} taskOpen={filled !== "next"} helpTopic="examCreation">
    {#snippet actions()}
      {#if exam}
        <VersionTabs
          versions={versionsOf(exam)}
          value={activeVersionId}
          onChange={switchVersion}
          onAdd={addVersion}
          canAddGroup={nextGroupLabel(exam) !== null}
          canAddRetake={nextRetakeLabel(exam) !== null}
        />
      {/if}
    {/snippet}
  </ExamPageHeader>

  {#if isLocalFallback}
    <Alert severity="warning" class="mb-6">{$t("exam.page.localFallback.banner")}</Alert>
  {/if}

  <ResultsOnlyNotice {exercises} shared={exam?.isShared} class="mb-6" />

  {#if errorMsg}
    <Alert severity="danger" class="mb-6">{errorMsg}</Alert>
  {/if}

  {#if !exam}
    <div class="text-muted">{$t("exam.page.loading")}</div>
  {:else}
    {@const activeVersion = findVersion(exam, activeVersionId)}
    {#if versionNotice}
      <Alert severity="info" class="mb-4" onDismiss={() => (versionNotice = "")}>{versionNotice}</Alert>
    {/if}
    {#if versionError}
      <Alert severity="danger" class="mb-4">{versionError}</Alert>
    {/if}
    {#if versionsOf(exam).length > 1}
      <div class="mb-4 flex flex-wrap items-end gap-3">
        {#if activeVersion.kind === "retake"}
          <Field compact label={$t("versions.retakeDate")} info={$t("versions.retakeDateHint")}>
            {#snippet children({ id })}
              <TextInput {id} size="sm" value={activeVersion.datum ?? ""} placeholder={exam?.datum ?? ""} onchange={(e) => setRetakeDate((e.currentTarget as HTMLInputElement).value)} />
            {/snippet}
          </Field>
        {/if}
        <Button variant="text" size="sm" severity="danger" icon={actionIcons.delete} onClick={() => (removingVersion = true)}>{$t("versions.remove")}</Button>
      </div>
      {#if activeVersion.id !== defaultVersion(exam).id}
        <VersionStructureNotice
          class="mb-4"
          baseLabel={defaultVersion(exam).label}
          label={activeVersion.label}
          base={versionContents.get(defaultVersion(exam).id)}
          current={{ exercises, mcGroups, items: effectiveItems }}
        />
      {/if}
    {/if}
    <!-- From xl a two-row grid: tabs beside the preview toolbar, the card beside the PDF, so both columns line up (issue #212). -->
    <div class="grid min-w-0 grid-cols-1 items-start gap-x-6 gap-y-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:grid-rows-[auto_1fr] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div class="flex min-w-0 flex-col gap-4 xl:contents {shownTab === 'preview' ? 'hidden' : ''}">
        <Tabs class="xl:col-start-1 xl:row-start-1 xl:self-end" items={tabItems} value={shownTab} label={$t("exam.content.tabsLabel")} onChange={(id) => (tab = id as typeof tab)} />
        <div class="min-w-0 xl:col-start-1 xl:row-start-2 {shownTab === 'exercises' ? '' : 'hidden'}">
          <ExerciseList
            {exercises}
            {mcGroups}
            {libraryExercises}
            {examItems}
            saveStatus={$linksSave}
            addFilled={filled === "addExercises"}
            onRemove={removeExerciseLink}
            onAddExercises={() => picker?.open()}
            onMoveUp={(idx) => moveExamItem(idx, "up")}
            onMoveDown={(idx) => moveExamItem(idx, "down")}
            onMoveExamItem={moveExamItem}
            onRemoveMcGroup={removeMcGroup}
            onEditMcGroup={(groupId) => picker?.editMcGroup(groupId)}
            pageBreaks={boundExam?.pageBreaks ?? []}
            onTogglePageBreak={toggleExamPageBreak}
            onOpenExercise={(ex) => (quickEditEx = ex)}
          />
        </div>
      </div>

      <div class="min-w-0 xl:contents {shownTab === 'preview' ? '' : 'hidden'}">
        {#if shownTab === "preview"}
          <Tabs items={tabItems} value={shownTab} label={$t("exam.content.tabsLabel")} onChange={(id) => (tab = id as typeof tab)} class="mb-4 xl:hidden" />
        {/if}
        <ExamPreviewPanel
          exam={boundExam ?? exam}
          {exercises}
          {libraryExercises}
          {mcGroups}
          examItems={effectiveItems}
          {loaded}
          {layoutVersion}
          draft
          refreshSources={refreshExamSources}
          onSourceClick={({ exerciseId, line, column }) => {
            const ex = exercises.find((e) => e.id === exerciseId) ?? libraryExercises.find((e) => e.id === exerciseId);
            if (!ex) return;
            quickEditCursor = { line, column };
            quickEditEx = ex;
          }}
        />
      </div>
    </div>
  {/if}
</PageShell>

<CreateRetakeDialog bind:this={retakeDialog} onDone={retakeCreated} />

<ExamExercisePicker
  bind:this={picker}
  bind:exercises
  bind:mcGroups
  bind:examItems
  bind:libraryExercises
  onSaveLinks={saveExerciseLinks}
  onQuickEdit={(ex) => (quickEditEx = ex)}
  onNewExercise={() => (creatingExercise = true)}
/>

<ConfirmDialog
  open={removingVersion}
  title={$t("versions.removeTitle", { label: exam ? findVersion(exam, activeVersionId).label : "" })}
  message={$t("versions.removeMessage")}
  confirmText={$t("versions.remove")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={async () => { removingVersion = false; await removeActiveVersion(); }}
  onCancel={() => (removingVersion = false)}
/>

<ExerciseEditorModal
  isOpen={quickEditEx !== null || creatingExercise}
  editingExercise={quickEditEx}
  initialCursor={quickEditCursor}
  onClose={() => {
    quickEditEx = null;
    quickEditCursor = null;
    creatingExercise = false;
  }}
  onSave={handleEditorSaved}
/>

