<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** A course's gradebook (issue #375, docs/dev/gradebook.md): the grading structure, graded items, one-tap New grade, grades edited in place at the tapped cell with Undo, the course's exams with their live grades and weighted averages per term. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faPlus, faSliders } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { isPhone } from "#lib/stores/viewport";
  import { Alert, Button, EmptyState, FloatingNotice, actionIcons, Card } from "#lib/components/ui";
  import CoursePageFrame from "#lib/components/courses/CoursePageFrame.svelte";
  import GradeCellEditor from "#lib/components/gradebook/GradeCellEditor.svelte";
  import Gradebook from "#lib/components/gradebook/Gradebook.svelte";
  import StudentInsight from "#lib/components/gradebook/StudentInsight.svelte";
  import ExamCategoryPrompt from "#lib/components/gradebook/ExamCategoryPrompt.svelte";
  import ExamRowPickDialog from "#lib/components/gradebook/ExamRowPickDialog.svelte";
  import GradeEntry from "#lib/components/gradebook/GradeEntry.svelte";
  import GradeImportDialog from "#lib/components/gradebook/GradeImportDialog.svelte";
  import GradeItemDialog from "#lib/components/gradebook/GradeItemDialog.svelte";
  import NewGradeSheet from "#lib/components/gradebook/NewGradeSheet.svelte";
  import SchemeDialog from "#lib/components/gradebook/SchemeDialog.svelte";
  import StudentLog from "#lib/components/participation/StudentLog.svelte";
  import { classOrder, isActive } from "#lib/courses/courseRoster";
  import type { CourseRecord, GradeEntryRecord, GradeItemRecord } from "#lib/db/schema";
  import { courseYearsText } from "#lib/courses/rollover";
  import { openConflicts, type ExamGrades } from "#lib/gradebook/examGrades";
  import { yearReportTerm } from "#lib/gradebook/gradebookView";
  import { courseStartYear, orderedTerms } from "#lib/gradebook/schemes";
  import { finalItem, loadExamGrades, loadGradebook, valueLookup, type GradebookData } from "#lib/gradebook/gradebookData";
  import { MarkWriter, type Undo } from "#lib/gradebook/markWriter.svelte";
  import { lateJoiners } from "#lib/gradebook/collected";
  import { NoteWriter } from "#lib/participation/noteWriter.svelte";
  import { changedCells, suggestionsFor } from "#lib/participation/suggestions";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { collectedHref, courseHref, courseParticipationHref, examHref, sheetUseHref } from "#lib/utils/links";
  import { compareText } from "#lib/utils/listSort";
  import { moduleOn } from "#lib/modules/modules";

  let courseId = $derived(page.params.id ?? "");
  let data = $state.raw<GradebookData | null>(null);
  let missing = $state(false);
  let loadError = $state("");
  let examGrades = $state.raw<Map<string, ExamGrades>>(new Map());
  let failedExams = $state.raw<string[]>([]);
  /** Each term's report-grade item, generated until it gets its first grade. */
  let finals = $state.raw<Map<string, GradeItemRecord>>(new Map());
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
  // The scheme is read when a write runs, so the declaration order below does not matter.
  const writer = new MarkWriter(key, entriesChanged, () => scheme ?? null, (sid) => joined.get(sid));
  const noteWriter = new NoteWriter(key);

  let course = $derived(data?.course);
  // Terms in course order, so every block, header and width lists them alike (schemes saved before #408 may be unsorted).
  let scheme = $derived(course?.gradingScheme && { ...course.gradingScheme, terms: orderedTerms(course.gradingScheme.terms) });
  let startYear = $derived(course ? courseStartYear(course) : null);
  let readonly = $derived(!!course?.archivedAt);
  /** Late joiners' first day: collected parts before it do not count for them. */
  let joined = $derived(lateJoiners((data?.members ?? []).map((m) => m.enrolment)));
  let members = $derived(classOrder(data?.members ?? []));
  let activeMembers = $derived(members.filter((m) => isActive(m.enrolment)));
  /** Exams linked since the last visit: their category is asked once (never stored yet). */
  let newExamItems = $derived(data && scheme && !readonly ? data.items.filter((i) => i.type === "exam" && !data?.stored.has(i.id)) : []);
  let valueOf = $derived(data && scheme ? valueLookup(data, scheme, examGrades) : () => null);
  /** Items that take typed grades: everything but the exams, plus each term's report grades. */
  let entryItems = $derived([
    ...(data?.items.filter((i) => i.type !== "exam" && i.type !== "final" && !i.rubric && !i.collected) ?? []).sort((a, b) => compareText(b.date ?? "", a.date ?? "")),
    ...finals.values(),
    ...(draft && !data?.items.some((i) => i.id === draft?.id) ? [draft] : []),
  ]);
  /** Participation suggestions per item and student, and the taken-over grades they have moved away from. */
  let suggestions = $derived(scheme && data ? suggestionsFor(data.items, noteWriter.notes, scheme, members.map((m) => m.student.id)) : new Map());
  let changed = $derived(changedCells(data?.entries ?? [], suggestions));
  let logMembers = $derived(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "" })));
  const groupOf = (item: GradeItemRecord) => item.rubricGroup ?? item.id;
  /** A criterion sheet's columns live on their presentation's page (issue #387). */
  const openSheetUse = (item: GradeItemRecord, at: Parameters<typeof sheetUseHref>[2] = {}) => goto(sheetUseHref(courseId, groupOf(item), at));

  /** New grade offers criterion sheets and participation only with their app modules (issue #219). */
  let methods = $derived((["direct", "sheet", "participation", "collected", "import"] as const).filter((m) => (m !== "sheet" || $moduleOn("criterion_sheets")) && (m !== "participation" || $moduleOn("participation")) && (m !== "collected" || $moduleOn("collected_grades"))));
  let unlinked = $derived([...examGrades.values()].reduce((n, g) => n + g.unlinked, 0));
  /** Students with several graded papers in one exam (#467): all of them, and those still without the teacher's pick. */
  let conflicts = $derived([...examGrades.values()].reduce((n, g) => n + g.conflicts.size, 0));
  let unpicked = $derived(data ? openConflicts(data.items, examGrades) : 0);
  let pickOpen = $state(false);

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
      // Collected grades follow the date: a part whose day has come now counts (issue #443).
      if (!readonly) for (const i of loaded.items.filter((x) => x.collected)) void writer.collectedRecompute(i, activeMembers.map((m) => m.student.id));
      await loadNotes(id, loaded.items);
      if (isStale()) return;
      const s = loaded.course.gradingScheme;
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
      if (!isStale()) loadError = errorText(err);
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

  /** A collected grade (issue #443) is stored at once; its parts and scores live on its own page. */
  async function startCollected(item: GradeItemRecord) {
    newGradeOpen = false;
    try {
      await gradeItemRepository.save(item, key());
      await goto(collectedHref(courseId, item.id));
    } catch {
      notice?.show({ message: $t("gradebook.takeOver.createFailed"), timeoutMs: 6000 });
    }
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
      loadError = errorText(err);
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
    // A changed key (or anything else in the form) changes every collected result.
    if (item.collected) void writer.collectedRecompute(item, activeMembers.map((m) => m.student.id));
    // A new graded work goes straight to its class list.
    if (!known && item.type !== "exam" && item.type !== "final" && !item.rubric && !item.collected) entry = { itemId: item.id };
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
      if (item?.collected) {
        void goto(collectedHref(courseId, item.id));
        return;
      }
      if (item) entry = { itemId: item.id };
      const url = new URL(page.url.href);
      url.searchParams.delete("grade");
      void goto(url, { replace: true });
    });
  });

  // Each term's report-grade item, generated until it gets its first grade.
  $effect.pre(() => {
    const d = data;
    untrack(async () => {
      const isStale = finalGuard.begin();
      const terms = d?.course.gradingScheme?.terms ?? [];
      if (!d || !terms.length) {
        finals = new Map();
        return;
      }
      try {
        const yearTerm = d.course.gradingScheme ? yearReportTerm(d.course.gradingScheme) : null;
        const found = await Promise.all(terms.map((term) => finalItem(d.course.id, term.id, $t("gradebook.table.finalTitle", { term: term.id === yearTerm ? $t("gradebook.table.year") : term.name }), d.items)));
        if (!isStale()) finals = new Map(found.map((item, i) => [terms[i].id, item]));
      } catch {
        if (!isStale()) finals = new Map();
      }
    });
  });
</script>

<CoursePageFrame {courseId} course={data?.course} loading={!data && !missing} {loadError} errorTitle={$t("gradebook.loadFailed")} fallbackTitle={$t("gradebook.title")} active="grades" fill={!$isPhone} subtitle={course && courseYearsText(course)} helpTopic="gradebook" onRetry={reload}>
  {#snippet actions()}
    {#if scheme && !readonly}
      <Button size="sm" icon={faPlus} onClick={() => (newGradeOpen = true)} disabled={!activeMembers.length}>{$t("gradebook.newGrade.title")}</Button>
      <Button size="sm" variant="outlined" icon={actionIcons.import} onClick={() => openImport()} disabled={!members.length}>{$t("gradebook.import.open")}</Button>
      <Button size="sm" variant="outlined" icon={faSliders} onClick={() => (schemeOpen = true)}>{$t("gradebook.scheme.open")}</Button>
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
      {#if conflicts > 0}
        <Alert severity={unpicked > 0 ? "warning" : "info"} class="mb-4">
          {unpicked > 0 ? $t("gradebook.examPick.open", { count: unpicked }) : $t("gradebook.examPick.done", { count: conflicts })}
          {#if !readonly}<Button size="sm" variant="text" onClick={() => (pickOpen = true)}>{$t("gradebook.examPick.action")}</Button>{/if}
        </Alert>
      {/if}

      {#if members.length === 0}
        <Card variant="bordered" padded={false}>
          <p class="m-4 text-muted">{$t("gradebook.noStudents")} <a href={courseHref(courseId)} class="text-accent">{$t("gradebook.toStudents")}</a></p>
        </Card>
      {:else}
        <Gradebook
          {scheme}
          {startYear}
          items={data.items}
          {members}
          entries={data.entries}
          {examGrades}
          {valueOf}
          {finals}
          {readonly}
          {changed}
          onCell={openCell}
          {courseId}
          onEditItem={editItem}
          onStudent={(id) => insight?.open(id)}
        />
      {/if}
    {/if}
  {/if}
</CoursePageFrame>

{#if newExamItems.length && scheme && !schemeOpen && !examPromptLater}
  <ExamCategoryPrompt items={newExamItems} {scheme} key={key()} onSaved={() => void reload()} onClose={() => (examPromptLater = true)} />
{/if}
{#if pickOpen && data}
  <ExamRowPickDialog items={data.items.filter((i) => i.type === "exam")} {examGrades} nameOf={(sid) => members.find((m) => m.student.id === sid)?.student.studentName ?? ""} key={key()} onSaved={() => ((pickOpen = false), void reload())} onClose={() => (pickOpen = false)} />
{/if}
{#if schemeOpen && course}
  <SchemeDialog {course} key={key()} gradebook={data ?? undefined} onSaved={schemeSaved} onClose={() => (schemeOpen = false)} />
{/if}
{#if itemDialog && course && scheme}
  <GradeItemDialog
    courseId={course.id}
    courseTitle={course.title}
    {scheme}
    {startYear}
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
  <NewGradeSheet courseId={course.id} {scheme} {startYear} {methods} onCreate={startGrade} onCreateRubric={(items) => void startRubric(items)} onParticipation={startParticipation} onCollected={(item) => void startCollected(item)} onMore={moreSettings} onImport={() => openImport()} onClose={() => (newGradeOpen = false)} />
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
        const itemId = c.item.id;
        cell = null;
        entry = { itemId };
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
  <StudentInsight bind:this={insight} {scheme} {startYear} items={data?.items ?? []} {members} {valueOf} />
  <GradeImportDialog bind:this={importer} courseId={course.id} {scheme} {startYear} {members} {writer} onDone={imported} />
{/if}
<FloatingNotice bind:this={notice} placement="bottom" />
