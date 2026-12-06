<script lang="ts">
  /** A course's gradebook (issue #375, docs/dev/gradebook.md): the grading structure, graded items, quick entry on phones, the course's exams with their live grades and weighted averages per term. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { page } from "$app/state";
  import { faBolt, faPlus, faSliders } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, EmptyState, Field, PageHeader, PageShell, Panel, Select, Spinner } from "#lib/components/ui";
  import CourseTabs from "#lib/components/courses/CourseTabs.svelte";
  import GradebookTable from "#lib/components/gradebook/GradebookTable.svelte";
  import GradeEntry from "#lib/components/gradebook/GradeEntry.svelte";
  import GradeItemDialog from "#lib/components/gradebook/GradeItemDialog.svelte";
  import SchemeDialog from "#lib/components/gradebook/SchemeDialog.svelte";
  import { isActive } from "#lib/courses/courseRoster";
  import type { CourseRecord, GradeEntryRecord, GradeItemRecord, GradeTerm } from "#lib/db/schema";
  import type { ExamGrades } from "#lib/gradebook/examGrades";
  import { finalItem, loadExamGrades, loadGradebook, valueLookup, type GradebookData } from "#lib/gradebook/gradebookData";
  import { termOf } from "#lib/gradebook/schemes";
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
  let itemDialog = $state<{ item?: GradeItemRecord } | null>(null);
  let entry = $state<{ itemId?: string; studentId?: string } | null>(null);
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;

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
    ...(data?.items.filter((i) => i.type !== "exam" && i.type !== "final") ?? []).sort((a, b) => compareText(b.date ?? "", a.date ?? "")),
    ...(finalForScope ? [finalForScope] : []),
  ]);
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

  function openItem(item: GradeItemRecord) {
    if (!readonly) itemDialog = { item };
  }

  function schemeSaved(next: CourseRecord) {
    schemeOpen = false;
    // The scale may have changed, so exam grades are converted again.
    if (data) data = { ...data, course: next };
    void reload();
  }

  function itemSaved(item: GradeItemRecord) {
    itemDialog = null;
    if (!data) return;
    const known = data.items.some((i) => i.id === item.id);
    data = { ...data, items: known ? data.items.map((i) => (i.id === item.id ? item : i)) : [...data.items, item], stored: new Set([...data.stored, item.id]) };
  }

  function itemDeleted(itemId: string) {
    itemDialog = null;
    if (!data) return;
    data = { ...data, items: data.items.filter((i) => i.id !== itemId), entries: data.entries.filter((e) => e.itemId !== itemId) };
  }

  function entriesChanged(item: GradeItemRecord, entries: GradeEntryRecord[]) {
    if (!data) return;
    const items = data.items.some((i) => i.id === item.id) ? data.items : [...data.items, item];
    data = { ...data, items, entries, stored: new Set([...data.stored, item.id]) };
  }

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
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
          <Button icon={faBolt} onClick={() => (entry = {})}>{$t("gradebook.quickEntry")}</Button>
          <Button variant="outlined" icon={faPlus} onClick={() => (itemDialog = {})}>{$t("gradebook.newItem")}</Button>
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
            onCell={(item, studentId) => (entry = { itemId: item.id, studentId })}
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
    onSaved={itemSaved}
    onDeleted={itemDeleted}
    onClose={() => (itemDialog = null)}
  />
{/if}
{#if entry && data && scheme}
  <GradeEntry
    courseId={data.course.id}
    {scheme}
    items={entryItems}
    stored={data.stored}
    members={entry.studentId ? members : activeMembers}
    entries={data.entries}
    itemId={entry.itemId}
    studentId={entry.studentId}
    key={key()}
    onChange={entriesChanged}
    onClose={() => (entry = null)}
  />
{/if}
