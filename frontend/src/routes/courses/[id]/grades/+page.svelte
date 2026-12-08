<script lang="ts">
  /** A course's gradebook (issue #375, docs/dev/gradebook.md): the grading structure, graded items, one-tap New grade, grades edited in place at the tapped cell with Undo, the course's exams with their live grades and weighted averages per term. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faPlus, faSliders } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, EmptyState, Field, FloatingNotice, actionIcons, Panel, Select } from "#lib/components/ui";
  import CoursePageFrame from "#lib/components/courses/CoursePageFrame.svelte";
  import GradeCellEditor from "#lib/components/gradebook/GradeCellEditor.svelte";
  import GradebookTable from "#lib/components/gradebook/GradebookTable.svelte";
  import ClassTrend from "#lib/components/gradebook/ClassTrend.svelte";
  import StudentInsight from "#lib/components/gradebook/StudentInsight.svelte";
  import ExamCategoryPrompt from "#lib/components/gradebook/ExamCategoryPrompt.svelte";
  import GradeEntry from "#lib/components/gradebook/GradeEntry.svelte";
  import GradeImportDialog from "#lib/components/gradebook/GradeImportDialog.svelte";
  import GradeItemDialog from "#lib/components/gradebook/GradeItemDialog.svelte";
  import NewGradeSheet from "#lib/components/gradebook/NewGradeSheet.svelte";
  import SchemeDialog from "#lib/components/gradebook/SchemeDialog.svelte";
  import StudentLog from "#lib/components/participation/StudentLog.svelte";
  import { classOrder, isActive, today } from "#lib/courses/courseRoster";
  import type { CourseRecord, GradeEntryRecord, GradeItemRecord, GradeTerm } from "#lib/db/schema";
  import type { ExamGrades } from "#lib/gradebook/examGrades";
  import { keptScope } from "#lib/gradebook/averages";
  import { finalItem, loadExamGrades, loadGradebook, valueLookup, type GradebookData } from "#lib/gradebook/gradebookData";
  import { MarkWriter, type Undo } from "#lib/gradebook/markWriter.svelte";
  import { NoteWriter } from "#lib/participation/noteWriter.svelte";
  import { changedCells, suggestionsFor } from "#lib/participation/suggestions";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { courseHref, courseParticipationHref, examHref, sheetUseHref } from "#lib/utils/links";
  import { compareText } from "#lib/utils/listSort";

  let courseId = $derived(page.params.id ?? "");
  let data = $state.raw<GradebookData | null>(null);
  let missing = $state(false);
  let loadError = $state("");
  let examGrades = $state.raw<Map<string, ExamGrades>>(new Map());
  let failedExams = $state.raw<string[]>([]);
  let scope = $state("");
  let finalForScope = $state.raw<GradeItemRecord | undefined>(undefined);
  let schemeOpen = $state(false);
  let itemDialog = $state.raw<{ item?: GradeItemRecord } | null>(null);
  let entry = $state<{ itemId?: string; studentId?: string } | null>(null);
  let cell = $state.raw<{ item: GradeItemRecord; studentId: string; anchor: { x: number; y: number } } | null>(null);
  let newGradeOpen = $state(false);
  /** A New-grade item not stored yet: it joins the items with its first grade. */
  let draft = $state.raw<GradeItemRecord | null>(null);
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  let importer: ReturnType<typeof GradeImportDialog> | undefined = $state();
  let log: ReturnType<typeof StudentLog> | undefined = $state();
  let insight: ReturnType<typeof StudentInsight> | undefined = $state();
  let notesFailed = $state(false);
  /** "Later" on the exam category question: asked again on the next visit. */
  let examPromptLater = $state(false);
  const guard = createLoadGuard();
  const finalGuard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;
  const writer = new MarkWriter(key, entriesChanged);
  const noteWriter = new NoteWriter(key);

  let course = $derived(data?.course);
  let scheme = $derived(course?.gradingScheme);
  let readonly = $derived(!!course?.archivedAt);
  let members = $derived(classOrder(data?.members ?? []));
  let activeMembers = $derived(members.filter((m) => isActive(m.enrolment)));
  /** Exams linked since the last visit: their category is asked once (never stored yet). */
  let newExamItems = $derived(data && scheme && !readonly ? data.items.filter((i) => i.type === "exam" && !data?.stored.has(i.id)) : []);
  let valueOf = $derived(data && scheme ? valueLookup(data, scheme, examGrades) : () => null);
  /** Items that take typed grades: everything but the exams, plus the shown term's final grades. */
  let entryItems = $derived([
    ...(data?.items.filter((i) => i.type !== "exam" && i.type !== "final" && !i.rubric) ?? []).sort((a, b) => compareText(b.date ?? "", a.date ?? "")),
    ...(finalForScope ? [finalForScope] : []),
    ...(draft && !data?.items.some((i) => i.id === draft?.id) ? [draft] : []),
  ]);
  /** Participation suggestions per item and student, and the taken-over grades they have moved away from. */
  let suggestions = $derived(scheme && data ? suggestionsFor(data.items, noteWriter.notes, scheme, members.map((m) => m.student.id)) : new Map());
  let changed = $derived(changedCells(data?.entries ?? [], suggestions));
  let logMembers = $derived(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "" })));
  const groupOf = (item: GradeItemRecord) => item.rubricGroup ?? item.id;
  /** A criterion sheet's columns live on their presentation's page (issue #387). */
  const openSheetUse = (item: GradeItemRecord, at: Parameters<typeof sheetUseHref>[2] = {}) => goto(sheetUseHref(courseId, groupOf(item), at));
  let unlinked = $derived([...examGrades.values()].reduce((n, g) => n + g.unlinked, 0));

  /** Notes are read only when an item collects them; a failed read leaves the suggestions out and says so. */
  async function loadNotes(id: string, items: readonly GradeItemRecord[]) {
    notesFailed = false;
    if (!items.some((i) => i.participation)) {
      noteWriter.reset(id, []);
      return;
    }
    try {
      await noteWriter.load(id);
    } catch {
      notesFailed = true;
    }
  }

  async function load(id: string, clear = true) {
    const isStale = guard.begin();
    if (clear) {
      data = null;
      examGrades = new Map();
    }
    loadError = "";
    missing = false;
    try {
      await awaitSessionReady();
      const loaded = await loadGradebook(id, key());
      if (isStale()) return;
      if (!loaded) {
        missing = true;
        return;
      }
      data = loaded;
      writer.reset(loaded.entries, loaded.stored);
      await loadNotes(id, loaded.items);
      if (isStale()) return;
      const s = loaded.course.gradingScheme;
      if (s) scope = keptScope(scope, s, today());
      if (!s || !loaded.exams.length) {
        // A reload keeps the old exam grades until new ones arrive; with none to load they go.
        examGrades = new Map();
        failedExams = [];
        return;
      }
      const result = await loadExamGrades(loaded.exams, s, key());
      if (isStale()) return;
      examGrades = result.grades;
      failedExams = result.failed;
    } catch (err) {
      if (!isStale()) loadError = err instanceof Error ? err.message : String(err);
    }
  }

  const reload = () => load(courseId, false);

  function openCell(item: GradeItemRecord, studentId: string, el: HTMLElement) {
    if (item.rubric) {
      void openSheetUse(item, { tab: "grade", student: studentId });
      return;
    }
    const r = el.getBoundingClientRect();
    cell = { item, studentId, anchor: { x: r.left, y: r.bottom } };
  }

  /** Keyboard entry walks down the column; past the last student the popover closes. */
  function moveCell(step: -1 | 1) {
    if (!cell) return;
    const { item, studentId } = cell;
    const next = members[members.findIndex((m) => m.student.id === studentId) + step];
    const el = next && document.querySelector<HTMLElement>(`[data-cell="${item.id}|${next.student.id}"]`);
    if (!el) {
      cell = null;
      return;
    }
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    openCell(item, next.student.id, el);
  }

  function offerUndo(undo: Undo, message: string) {
    notice?.show({ message, action: { label: $t("gradebook.entry.undo"), onClick: () => void undo() }, timeoutMs: 6000, progress: true });
  }

  /** An oral item collects participation notes: stored at once (the page needs it), then the participation page opens on it. */
  async function startParticipation(item: GradeItemRecord) {
    newGradeOpen = false;
    try {
      await gradeItemRepository.save(item, key());
      await goto(courseParticipationHref(courseId, { item: item.id }));
    } catch {
      notice?.show({ message: $t("gradebook.takeOver.createFailed"), timeoutMs: 6000 });
    }
  }

  function openLog(studentId: string) {
    cell = null;
    entry = null;
    log?.open(studentId);
  }

  function startGrade(item: GradeItemRecord) {
    newGradeOpen = false;
    draft = item;
    entry = { itemId: item.id };
  }

  /** A sheet's items are stored at once (they are columns before the first grade), then their page opens on the plan. */
  async function startRubric(items: GradeItemRecord[]) {
    newGradeOpen = false;
    if (!data || !items.length) return;
    try {
      for (const item of items) await gradeItemRepository.save(item, key()); // NOSONAR: one item at a time
      data = { ...data, items: [...data.items, ...items], stored: new Set([...data.stored, ...items.map((i) => i.id)]) };
      writer.reset(data.entries, data.stored);
      await openSheetUse(items[0], { tab: "plan" });
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }

  /** Every entry point opens the one import dialog; from an item's class list it fills that item. */
  function openImport(into?: GradeItemRecord) {
    newGradeOpen = false;
    entry = null;
    importer?.open(into);
  }

  function imported(_items: GradeItemRecord[], undo: Undo, count: number) {
    offerUndo(undo, $t("gradebook.import.done", { count }));
  }

  function moreSettings() {
    newGradeOpen = false;
    itemDialog = {};
  }

  function editItem(item: GradeItemRecord) {
    if (!readonly) itemDialog = { item };
  }

  function schemeSaved(next: CourseRecord) {
    schemeOpen = false;
    // The scale may have changed, so exam grades are converted again.
    if (data) data = { ...data, course: next };
    void reload();
  }

  function itemSaved(item: GradeItemRecord, entries: GradeEntryRecord[]) {
    itemDialog = null;
    if (!data) return;
    const known = data.items.some((i) => i.id === item.id);
    data = { ...data, items: known ? data.items.map((i) => (i.id === item.id ? item : i)) : [...data.items, item], stored: new Set([...data.stored, item.id]), entries };
    if (draft?.id === item.id) draft = null;
    writer.reset(data.entries, data.stored);
    if (item.participation && !noteWriter.notes.length) void loadNotes(courseId, data.items);
    // A new graded work goes straight to its class list.
    if (!known && item.type !== "exam" && item.type !== "final" && !item.rubric) entry = { itemId: item.id };
  }

  function itemDeleted(itemId: string) {
    itemDialog = null;
    if (!data) return;
    data = { ...data, items: data.items.filter((i) => i.id !== itemId), entries: data.entries.filter((e) => e.itemId !== itemId), stored: new Set([...data.stored].filter((id) => id !== itemId)) };
    writer.reset(data.entries, data.stored);
  }

  function entriesChanged(item: GradeItemRecord, entries: GradeEntryRecord[]) {
    if (!data) return;
    if (draft?.id === item.id) draft = null;
    const items = data.items.some((i) => i.id === item.id) ? data.items : [...data.items, item];
    data = { ...data, items, entries, stored: new Set([...data.stored, item.id]) };
  }

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });

  // A course card's "Enter grade" lands here with ?new=1: open New grade once, then drop the parameter.
  $effect.pre(() => {
    if (!scheme || readonly || !page.url.searchParams.has("new")) return;
    untrack(() => {
      newGradeOpen = true;
      const url = new URL(page.url.href);
      url.searchParams.delete("new");
      void goto(url, { replace: true });
    });
  });

  // A home task's link lands here with ?grade=<item>: open its grading once, then drop the parameter.
  $effect.pre(() => {
    const id = page.url.searchParams.get("grade");
    const d = data;
    if (!id || !d || !scheme) return;
    untrack(() => {
      // An archived course is read-only: the link only drops its parameter.
      const item = readonly ? undefined : d.items.find((i) => i.id === id);
      if (item?.rubric) {
        void openSheetUse(item);
        return;
      }
      if (item) entry = { itemId: item.id };
      const url = new URL(page.url.href);
      url.searchParams.delete("grade");
      void goto(url, { replace: true });
    });
  });

  // The term's final-grade item, generated until it gets its first grade.
  $effect.pre(() => {
    const s = scope;
    const d = data;
    untrack(async () => {
      const isStale = finalGuard.begin();
      const term = d?.course.gradingScheme?.terms.find((x) => x.id === s);
      if (!d || !term) {
        finalForScope = undefined;
        return;
      }
      try {
        const found = await finalItem(d.course.id, term.id, $t("gradebook.table.finalTitle", { term: term.name }), d.items);
        if (!isStale()) finalForScope = found;
      } catch {
        if (!isStale()) finalForScope = undefined;
      }
    });
  });
</script>

<CoursePageFrame {courseId} course={data?.course} loading={!data && !missing} {loadError} errorTitle={$t("gradebook.loadFailed")} fallbackTitle={$t("gradebook.title")} active="grades" subtitle={course?.schoolYear} helpTopic="gradebook" onRetry={reload}>
  {#snippet actions()}
    {#if scheme && !readonly}
      <Button icon={faPlus} onClick={() => (newGradeOpen = true)} disabled={!activeMembers.length}>{$t("gradebook.newGrade.title")}</Button>
      <Button variant="outlined" icon={actionIcons.import} onClick={() => openImport()} disabled={!members.length}>{$t("gradebook.import.open")}</Button>
      <Button variant="outlined" icon={faSliders} onClick={() => (schemeOpen = true)}>{$t("gradebook.scheme.open")}</Button>
    {/if}
  {/snippet}
  {#if data}
    {#if !scheme}
      <EmptyState title={$t("gradebook.empty.title")} description={$t("gradebook.empty.body")}>
        {#snippet actions()}
          {#if !readonly}<Button icon={faSliders} onClick={() => (schemeOpen = true)}>{$t("gradebook.empty.choose")}</Button>{/if}
        {/snippet}
      </EmptyState>
    {:else}
      {#if failedExams.length}
        <Alert severity="warning" class="mb-4" title={$t("gradebook.examsFailed")}>
          <ul class="m-0 ps-4">
            {#each data.exams.filter((e) => failedExams.includes(e.id)) as exam (exam.id)}<li><a href={examHref(exam.id)} class="text-accent">{exam.title}</a></li>{/each}
          </ul>
        </Alert>
      {/if}
      {#if notesFailed}
        <Alert severity="warning" class="mb-4">{$t("gradebook.takeOver.notesFailed")}</Alert>
      {/if}
      {#if unlinked > 0}
        <Alert severity="info" class="mb-4">{$t("gradebook.unlinked", { count: unlinked })}</Alert>
      {/if}

      <ClassTrend {scheme} items={data.items} ids={activeMembers.map((m) => m.student.id)} {valueOf} {scope} />
      <Panel bare>
        {#snippet actions()}
          <Field compact label={$t("gradebook.scope")} class="w-48">
            {#snippet children({ id })}
              <Select {id} size="sm" bind:value={scope}>
                {#each scheme.terms as term (term.id)}<option value={term.id}>{term.name}</option>{/each}
                {#if scheme.yearAverage}<option value="year">{$t("gradebook.wholeYear")}</option>{/if}
              </Select>
            {/snippet}
          </Field>
        {/snippet}
        {#if members.length === 0}
          <p class="m-4 text-muted">{$t("gradebook.noStudents")} <a href={courseHref(courseId)} class="text-accent">{$t("gradebook.toStudents")}</a></p>
        {:else}
          <GradebookTable
            {scheme}
            items={data.items}
            {members}
            entries={data.entries}
            {examGrades}
            {valueOf}
            {scope}
            finalItem={scope === "year" ? undefined : finalForScope}
            {readonly}
            {changed}
            onCell={openCell}
            {courseId}
            onEditItem={editItem}
            onStudent={(id) => insight?.open(id)}
          />
        {/if}
      </Panel>
      <p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.legend")}</p>
    {/if}
  {/if}
</CoursePageFrame>

{#if newExamItems.length && scheme && !schemeOpen && !examPromptLater}
  <ExamCategoryPrompt items={newExamItems} {scheme} key={key()} onSaved={() => void reload()} onClose={() => (examPromptLater = true)} />
{/if}
{#if schemeOpen && course}
  <SchemeDialog {course} key={key()} gradebook={data ?? undefined} onSaved={schemeSaved} onClose={() => (schemeOpen = false)} />
{/if}
{#if itemDialog && course && scheme}
  <GradeItemDialog
    courseId={course.id}
    courseTitle={course.title}
    {scheme}
    item={itemDialog.item}
    members={activeMembers}
    key={key()}
    entries={data?.entries ?? []}
    onSaved={itemSaved}
    onDeleted={itemDeleted}
    onClose={() => (itemDialog = null)}
  />
{/if}
{#if newGradeOpen && course && scheme}
  <NewGradeSheet courseId={course.id} {scheme} onCreate={startGrade} onCreateRubric={(items) => void startRubric(items)} onParticipation={startParticipation} onMore={moreSettings} onImport={() => openImport()} onClose={() => (newGradeOpen = false)} />
{/if}
{#if cell && scheme}
  {@const c = cell}
  {#key `${c.item.id}|${c.studentId}`}
    <GradeCellEditor
      {scheme}
      item={c.item}
      studentId={c.studentId}
      studentName={members.find((m) => m.student.id === c.studentId)?.student.studentName ?? ""}
      {writer}
      suggestion={suggestions.get(c.item.id)?.get(c.studentId)}
      onOpenLog={openLog}
      anchor={c.anchor}
      onSaved={offerUndo}
      onMove={moveCell}
      onAll={() => {
        cell = null;
        entry = { itemId: c.item.id };
      }}
      onClose={() => (cell = null)}
    />
  {/key}
{/if}
{#if entry && data && scheme}
  <GradeEntry
    {scheme}
    items={entryItems}
    members={entry.studentId ? members : activeMembers}
    itemId={entry.itemId}
    studentId={entry.studentId}
    {suggestions}
    {writer}
    onImport={openImport}
    onSettings={(item) => {
      entry = null;
      itemDialog = { item };
    }}
    onClose={() => {
      entry = null;
      draft = null;
    }}
  />
{/if}
{#if course && scheme}
  <StudentLog bind:this={log} {course} {scheme} members={logMembers} writer={noteWriter} {readonly} />
  <StudentInsight bind:this={insight} {scheme} items={data?.items ?? []} {members} {valueOf} />
  <GradeImportDialog bind:this={importer} courseId={course.id} {scheme} {members} {writer} onDone={imported} />
{/if}
<FloatingNotice bind:this={notice} placement="bottom" />
