<script lang="ts">
  /** A course's gradebook (issue #375, docs/dev/gradebook.md): the grading structure, graded items, one-tap New grade, grades edited in place at the tapped cell with Undo, the course's exams with their live grades and weighted averages per term. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faPlus, faSliders } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, EmptyState, Field, FloatingNotice, PageHeader, actionIcons, PageShell, Panel, Select, Spinner } from "#lib/components/ui";
  import CourseTabs from "#lib/components/courses/CourseTabs.svelte";
  import GradeCellEditor from "#lib/components/gradebook/GradeCellEditor.svelte";
  import GradebookTable from "#lib/components/gradebook/GradebookTable.svelte";
  import GradeEntry from "#lib/components/gradebook/GradeEntry.svelte";
  import GradeImportDialog from "#lib/components/gradebook/GradeImportDialog.svelte";
  import GradeItemDialog from "#lib/components/gradebook/GradeItemDialog.svelte";
  import NewGradeSheet from "#lib/components/gradebook/NewGradeSheet.svelte";
  import RubricEntry from "#lib/components/gradebook/RubricEntry.svelte";
  import SchemeDialog from "#lib/components/gradebook/SchemeDialog.svelte";
  import { isActive } from "#lib/courses/courseRoster";
  import type { CourseRecord, GradeEntryRecord, GradeItemRecord, GradeTeam, GradeTerm } from "#lib/db/schema";
  import type { ExamGrades } from "#lib/gradebook/examGrades";
  import { finalItem, loadExamGrades, loadGradebook, saveRubricTeams, valueLookup, type GradebookData } from "#lib/gradebook/gradebookData";
  import { MarkWriter, type Undo } from "#lib/gradebook/markWriter.svelte";
  import { termOf } from "#lib/gradebook/schemes";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { courseHref, examHref } from "#lib/utils/links";
  import { compareText } from "#lib/utils/listSort";
  import { today } from "#lib/courses/courseRoster";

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
  /** The criterion-sheet entry (issue #387): the items of one use of a sheet, optionally at a student. */
  let rubric = $state<{ group: string; studentId?: string } | null>(null);
  /** A New-grade item not stored yet: it joins the items with its first grade. */
  let draft = $state.raw<GradeItemRecord | null>(null);
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  let importer: ReturnType<typeof GradeImportDialog> | undefined = $state();
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;
  const writer = new MarkWriter(key, entriesChanged);

  let course = $derived(data?.course);
  let scheme = $derived(course?.gradingScheme);
  let readonly = $derived(!!course?.archivedAt);
  let members = $derived(
    [...(data?.members ?? [])].sort(
      (a, b) => (a.enrolment.classPosition ?? 1e9) - (b.enrolment.classPosition ?? 1e9) || compareText(a.student.studentName ?? "", b.student.studentName ?? "")
    )
  );
  let activeMembers = $derived(members.filter((m) => isActive(m.enrolment)));
  let valueOf = $derived(data && scheme ? valueLookup(data, scheme, examGrades) : () => null);
  /** Items that take typed grades: everything but the exams, plus the shown term's final grades. */
  let entryItems = $derived([
    ...(data?.items.filter((i) => i.type !== "exam" && i.type !== "final" && !i.rubric) ?? []).sort((a, b) => compareText(b.date ?? "", a.date ?? "")),
    ...(finalForScope ? [finalForScope] : []),
    ...(draft && !data?.items.some((i) => i.id === draft?.id) ? [draft] : []),
  ]);
  const groupOf = (item: GradeItemRecord) => item.rubricGroup ?? item.id;
  /** The open sheet's items in the sheet's order of grades. */
  let rubricItems = $derived.by(() => {
    if (!rubric || !data) return [];
    const group = rubric.group;
    const items = data.items.filter((i) => i.rubric && groupOf(i) === group);
    const order = (i: GradeItemRecord) => i.rubric?.content.grades.findIndex((g) => g.id === i.rubric?.gradeId) ?? 0;
    return items.sort((a, b) => order(a) - order(b));
  });
  let unlinked = $derived([...examGrades.values()].reduce((n, g) => n + g.unlinked, 0));

  /** The shown term survives a reload unless the scheme dropped it; the first load opens today's term. */
  function keptScope(current: string, terms: readonly GradeTerm[]): string {
    if (current === "year" || terms.some((x) => x.id === current)) return current;
    return termOf(today(), terms) ?? "year";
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
      const s = loaded.course.gradingScheme;
      if (s) scope = keptScope(scope, s.terms);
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
      rubric = { group: groupOf(item), studentId };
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

  function startGrade(item: GradeItemRecord) {
    newGradeOpen = false;
    draft = item;
    entry = { itemId: item.id };
  }

  /** A sheet's items are stored at once (they are columns before the first grade), then its entry opens. */
  async function startRubric(items: GradeItemRecord[]) {
    newGradeOpen = false;
    if (!data || !items.length) return;
    try {
      for (const item of items) await gradeItemRepository.save(item, key()); // NOSONAR: one item at a time
      data = { ...data, items: [...data.items, ...items], stored: new Set([...data.stored, ...items.map((i) => i.id)]) };
      writer.reset(data.entries, data.stored);
      rubric = { group: groupOf(items[0]) };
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

  function openItem(item: GradeItemRecord) {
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
    // A new graded work goes straight to its class list.
    if (!known && item.type !== "exam" && item.type !== "final" && !item.rubric) entry = { itemId: item.id };
    if (item.rubricGroup) void shareTeams(item);
  }

  /** Groups belong to one use of a sheet: every column of it gets them (issue #387). Throws, so the groups dialog shows the error. */
  async function saveTeams(items: readonly GradeItemRecord[], teams: GradeTeam[]) {
    const saved = await saveRubricTeams(items, teams, key());
    const byId = new Map(saved.map((i) => [i.id, i]));
    if (data) data = { ...data, items: data.items.map((i) => byId.get(i.id) ?? i) };
  }

  /** The item dialog changed one column's groups: the other columns of the sheet follow, then the sheet's entry opens again. */
  async function shareTeams(item: GradeItemRecord) {
    if (!data) return;
    try {
      await saveTeams(data.items.filter((i) => i.id !== item.id && i.rubricGroup === item.rubricGroup), item.teams ?? []);
      rubric = { group: groupOf(item) };
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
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
      const item = d.items.find((i) => i.id === id);
      if (item?.rubric) rubric = { group: groupOf(item) };
      else if (item) entry = { itemId: item.id };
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
      const term = d?.course.gradingScheme?.terms.find((x) => x.id === s);
      finalForScope = d && term ? await finalItem(d.course.id, term.id, $t("gradebook.table.finalTitle", { term: term.name }), d.items) : undefined;
    });
  });
</script>

<svelte:head>
  <title>{course?.title ?? $t("gradebook.title")} — Examance</title>
</svelte:head>

<PageShell width="fluid">
  {#if loadError}
    <Alert severity="danger" title={$t("gradebook.loadFailed")}>
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={reload}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if missing}
    <Alert severity="warning" title={$t("courses.detail.notFound")}>
      <a href="/courses" class="text-accent">{$t("courses.detail.back")}</a>
    </Alert>
  {:else if !data || !course}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else}
    <PageHeader level="h1" title={course.title} subtitle={course.schoolYear} back={{ href: "/courses", label: $t("courses.detail.back") }} helpTopic="gradebook">
      {#snippet actions()}
        {#if scheme && !readonly}
          <Button icon={faPlus} onClick={() => (newGradeOpen = true)} disabled={!activeMembers.length}>{$t("gradebook.newGrade.title")}</Button>
          <Button variant="outlined" icon={actionIcons.import} onClick={() => openImport()} disabled={!members.length}>{$t("gradebook.import.open")}</Button>
          <Button variant="outlined" icon={faSliders} onClick={() => (schemeOpen = true)}>{$t("gradebook.scheme.open")}</Button>
        {/if}
      {/snippet}
    </PageHeader>
    <CourseTabs {courseId} active="grades" />

    {#if readonly}<Alert severity="info" class="mb-4">{$t("courses.detail.archivedNote")}</Alert>{/if}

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
      {#if unlinked > 0}
        <Alert severity="info" class="mb-4">{$t("gradebook.unlinked", { count: unlinked })}</Alert>
      {/if}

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
            onCell={openCell}
            onItem={openItem}
          />
        {/if}
      </Panel>
      <p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.legend")}</p>
    {/if}
  {/if}
</PageShell>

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
  <NewGradeSheet courseId={course.id} {scheme} members={activeMembers} onCreate={startGrade} onCreateRubric={(items) => void startRubric(items)} onMore={moreSettings} onImport={() => openImport()} onClose={() => (newGradeOpen = false)} />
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
{#if rubric && scheme && rubricItems.length}
  <RubricEntry
    {scheme}
    items={rubricItems}
    members={rubric.studentId ? members : activeMembers}
    studentId={rubric.studentId}
    {writer}
    onTeams={readonly ? undefined : (teams) => saveTeams(rubricItems, teams)}
    onSettings={readonly ? undefined : (item) => {
      rubric = null;
      itemDialog = { item };
    }}
    onClose={() => (rubric = null)}
  />
{/if}
{#if course && scheme}
  <GradeImportDialog bind:this={importer} courseId={course.id} {scheme} {members} {writer} onDone={imported} />
{/if}
<FloatingNotice bind:this={notice} placement="bottom" />
