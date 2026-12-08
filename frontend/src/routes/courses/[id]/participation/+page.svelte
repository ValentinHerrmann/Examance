<script lang="ts">
  /** A course's participation (issue #389, docs/dev/participation.md): a tap on a student in the class list or the seating plan opens the quick sheet, the rows show the logged marks, counts and suggestions, the list sets the period's final grade, the seating plan always fills the screen (`SeatingFullscreen`, left through Back), and symbols, periods, each student's log and the seating plans are edited here. Notes write through one page-owned `NoteWriter`, grades through a `MarkWriter`, both with Undo. */
  import { onDestroy, untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faChair, faList, faPlus, faSliders, faTableCells } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, EmptyState, Field, FloatingNotice, SaveStatus, Select, type Notice } from "#lib/components/ui";
  import CoursePageFrame from "#lib/components/courses/CoursePageFrame.svelte";
  import SchemeDialog from "#lib/components/gradebook/SchemeDialog.svelte";
  import FinalGradeSelect from "#lib/components/participation/FinalGradeSelect.svelte";
  import LessonDateBar from "#lib/components/participation/LessonDateBar.svelte";
  import NoteSheet from "#lib/components/participation/NoteSheet.svelte";
  import ParticipationList from "#lib/components/participation/ParticipationList.svelte";
  import SeatingEditor from "#lib/components/participation/SeatingEditor.svelte";
  import SeatingFullscreen, { enterPhoneFullscreen } from "#lib/components/participation/SeatingFullscreen.svelte";
  import SeatingView from "#lib/components/participation/SeatingView.svelte";
  import StudentLog from "#lib/components/participation/StudentLog.svelte";
  import { classOrder, isActive, today } from "#lib/courses/courseRoster";
  import type { CourseRecord, GradeEntryRecord, GradeItemRecord } from "#lib/db/schema";
  import { courseYearsText } from "#lib/courses/rollover";
  import { loadGradebook, type GradebookData } from "#lib/gradebook/gradebookData";
  import { newGradeItem } from "#lib/gradebook/sheetUse";
  import { MarkWriter, type Mark, type Undo } from "#lib/gradebook/markWriter.svelte";
  import { formatEntry } from "#lib/gradebook/scales";
  import { courseStartYear, termOf, termRange } from "#lib/gradebook/schemes";
  import { statsByStudent, studentStats, type StudentStats } from "#lib/participation/notes";
  import { takeOverMarks } from "#lib/participation/suggestions";
  import { NoteWriter, type NoteOutcome } from "#lib/participation/noteWriter.svelte";
  import { currentPeriod, periodsOf } from "#lib/participation/periods";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { fmt } from "#lib/utils/format";
  import { courseGradesHref, courseHref } from "#lib/utils/links";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { safeLocalStorage } from "#lib/utils/storage";

  const VIEW_KEY = "participation_view";
  const NOTICE_MS = 6000;

  let courseId = $derived(page.params.id ?? "");
  let data = $state.raw<GradebookData | null>(null);
  let missing = $state(false);
  let loadError = $state("");
  let actionError = $state("");
  let creating = $state(false);
  let view = $state<"list" | "seating">(safeLocalStorage.getItem(VIEW_KEY) === "seating" ? "seating" : "list");
  let schemeOpen = $state(false);
  let lessonDate = $state(today());
  let chosenPlanId = $state<string | undefined>(undefined);
  let noticeShown = $state(false);
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  let sheet: ReturnType<typeof NoteSheet> | undefined = $state();
  let log: ReturnType<typeof StudentLog> | undefined = $state();
  let editor: ReturnType<typeof SeatingEditor> | undefined = $state();
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;
  const writer = new NoteWriter(key);
  const marks = new MarkWriter(key, entriesChanged);

  let course = $derived(data?.course);
  let scheme = $derived(course?.gradingScheme);
  let readonly = $derived(!!course?.archivedAt);
  let members = $derived(classOrder(data?.members ?? []));
  let activeMembers = $derived(members.filter((m) => isActive(m.enrolment)));
  let logMembers = $derived(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "" })));
  let periods = $derived(periodsOf(data?.items ?? []));
  let period = $derived(currentPeriod(periods, page.url.searchParams.get("item"), today()));
  let stats = $derived(scheme ? statsByStudent(writer.notes, scheme, period?.participation) : new Map<string, StudentStats>());
  let plans = $derived(course?.seatingPlans ?? []);
  let plan = $derived(plans.find((p) => p.id === (chosenPlanId ?? course?.activeSeatingPlanId)) ?? plans[0]);

  const statsOf = (id: string): StudentStats => stats.get(id) ?? studentStats([], scheme ?? { symbols: [], scale: "grades", tendencies: false }, period?.participation);
  const nameOf = (id: string) => members.find((m) => m.student.id === id)?.student.studentName ?? "";
  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const day = (iso: string) => $fmt.date(`${iso}T00:00`);

  async function load(id: string, clear = true) {
    const isStale = guard.begin();
    if (clear) {
      data = null;
      chosenPlanId = undefined;
    }
    lessonDate = today();
    loadError = "";
    missing = false;
    try {
      await awaitSessionReady();
      const [loaded] = await Promise.all([loadGradebook(id, key()), writer.load(id)]);
      if (isStale()) return;
      if (!loaded) {
        missing = true;
        return;
      }
      marks.reset(loaded.entries, loaded.stored);
      data = loaded;
    } catch (err) {
      if (!isStale()) loadError = errorText(err);
    }
  }

  const reload = () => load(courseId, false);

  function setView(next: "list" | "seating") {
    view = next;
    safeLocalStorage.setItem(VIEW_KEY, next);
  }

  /** The seating plan always opens on the whole screen; a history entry lets the back button leave it. */
  function openSeating() {
    enterPhoneFullscreen();
    setView("seating");
  }

  /** Back to the class list, dropping the plan's history entry (or the one still landing), so the next Back leaves the page as expected. */
  function leaveSeating() {
    setView("list");
    if (page.state.seatingFullscreen) history.back();
    else if (entryPending) backWhenLanded = true;
  }

  function selectPeriod(itemId: string) {
    const url = new URL(page.url.href);
    url.searchParams.set("item", itemId);
    void goto(url, { replace: true, reset: false });
  }

  /** A new period over today's term, stored at once. */
  async function newPeriod() {
    if (!data || !scheme) return;
    creating = true;
    actionError = "";
    try {
      const startYear = courseStartYear(data.course);
      const range = termRange(today(), scheme.terms, startYear);
      const term = scheme.terms.find((x) => x.id === termOf(today(), scheme?.terms ?? [], startYear))?.name;
      const title = term ? $t("participation.period.titleTerm", { term }) : $t("participation.period.title");
      const item = { ...newGradeItem(data.course.id, "oral", title, scheme, range.from, startYear), participation: range };
      await gradeItemRepository.save(item, key());
      data = { ...data, items: [...data.items, item], stored: new Set([...data.stored, item.id]) };
      selectPeriod(item.id);
    } catch (err) {
      actionError = errorText(err);
    } finally {
      creating = false;
    }
  }

  /** The plan shown here; a teacher's choice is also stored as the course's active plan. */
  async function choosePlan(id: string) {
    chosenPlanId = id;
    actionError = "";
    if (readonly || !course) return;
    try {
      courseSaved(await courseRepository.update(course, (stored) => ({ ...stored, activeSeatingPlanId: id }), key()));
    } catch (err) {
      actionError = errorText(err);
    }
  }

  /** Renamed symbols rewrote the notes, so they are read again. */
  function schemeSaved(next: CourseRecord, renamed: boolean) {
    schemeOpen = false;
    courseSaved(next);
    if (renamed) void reload();
  }

  function courseSaved(next: CourseRecord) {
    if (data) data = { ...data, course: next };
    chosenPlanId = undefined;
  }

  function showNotice(next: Notice) {
    notice?.show({ ...next, timeoutMs: NOTICE_MS, onClose: () => (noticeShown = false) });
    noticeShown = true;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (noticeShown = false), NOTICE_MS);
  }

  /** Undo for a write that went through; a note erased elsewhere meanwhile is reported; a failure shows in the save status. */
  function offer(outcome: NoteOutcome, message: string) {
    if (outcome === "gone") showNotice({ message: $t("participation.gone") });
    else if (outcome) showNotice({ message, action: { label: $t("participation.undo"), onClick: () => void outcome() }, progress: true });
  }

  function openSheet(studentId: string) {
    if (!readonly) sheet?.open({ student: { id: studentId, name: nameOf(studentId) }, date: lessonDate || today() });
  }

  function entriesChanged(item: GradeItemRecord, entries: GradeEntryRecord[]) {
    if (!data) return;
    const items = data.items.some((i) => i.id === item.id) ? data.items : [...data.items, item];
    data = { ...data, items, entries, stored: new Set([...data.stored, item.id]) };
  }

  function offerGradeUndo(undo: Undo | null, message: string) {
    if (undo) showNotice({ message, action: { label: $t("participation.undo"), onClick: () => void undo() }, progress: true });
  }

  /** The period's final grade from the row's dropdown; an empty mark removes it. */
  async function setFinal(studentId: string, mark: Mark) {
    if (!period || !scheme || readonly) return;
    const text = mark.value !== undefined ? formatEntry(mark, period, scheme) : $t("participation.final.removed");
    offerGradeUndo(await marks.mark(period, studentId, mark), `${nameOf(studentId)}: ${text}`);
  }

  /** Every counting suggestion becomes the final grade, except grades set by hand; one Undo for all. */
  async function takeOverAll() {
    if (!period || !scheme || readonly) return;
    const suggestions = new Map(activeMembers.flatMap((m) => {
      const s = statsOf(m.student.id).suggestion;
      return s ? [[m.student.id, s] as const] : [];
    }));
    const item = period;
    const { marks: taken, skipped } = takeOverMarks(item, scheme, suggestions, activeMembers.map((m) => m.student.id), (sid) => marks.entryOf(item.id, sid));
    const undo = taken.length ? await marks.importMarks(item, taken) : null;
    const message = $t("gradebook.entry.takeOverAllDone", { count: taken.length, skipped });
    if (undo) offerGradeUndo(undo, message);
    else showNotice({ message });
  }

  onDestroy(() => clearTimeout(noticeTimer));

  /** Whether the fullscreen history entry was seen, so Back (state gone) leaves the plan. */
  let fullscreenSeen = false;
  /** One history entry per opening, even if the effect runs again before the shallow navigation lands. */
  let entryPending = false;
  /** The plan was left before its entry landed: drop the entry once it does. */
  let backWhenLanded = false;

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });

  // The seating view gets its history entry (kept over a reload) once the plan shows; Back drops the entry and returns to the list. A ?student= link is consumed first, so its replace never overwrites the entry.
  $effect.pre(() => {
    const on = !!page.state.seatingFullscreen;
    const shown = view === "seating" && !!scheme && activeMembers.length > 0;
    const linkPending = page.url.searchParams.has("student");
    untrack(() => {
      if (on) entryPending = false;
      if (on && backWhenLanded) {
        backWhenLanded = false;
        history.back();
      } else if (!on && fullscreenSeen && view === "seating") setView("list");
      else if (!on && shown && !linkPending && !entryPending) {
        entryPending = true;
        void goto(page.url.href, { state: { ...page.state, seatingFullscreen: true }, shallow: true, persistState: true });
      }
      fullscreenSeen = on;
    });
  });

  // A link with ?student= opens that student's log once, then drops the parameter.
  $effect.pre(() => {
    const studentId = page.url.searchParams.get("student");
    if (!studentId || !data || !log) return;
    untrack(() => {
      log?.open(studentId);
      const url = new URL(page.url.href);
      url.searchParams.delete("student");
      void goto(url, { replace: true, reset: false, state: page.state });
    });
  });
</script>

<CoursePageFrame
  {courseId}
  {course}
  loading={!data && !missing}
  {loadError}
  errorTitle={$t("participation.loadFailed")}
  fallbackTitle={$t("participation.title")}
  active="participation"
  subtitle={course && courseYearsText(course)}
  helpTopic="participation"
  onRetry={reload}
>
  {#snippet actions()}
    <SaveStatus status={writer.status} />
    {#if period}<SaveStatus status={marks.status} />{/if}
    {#if scheme && !readonly}
      <Button variant="outlined" icon={faPlus} loading={creating} disabled={creating} onClick={newPeriod}>{$t("participation.period.new")}</Button>
    {/if}
  {/snippet}
  {#snippet children(current)}
    {#if actionError}<Alert severity="danger" class="mb-4" onDismiss={() => (actionError = "")}>{actionError}</Alert>{/if}
    {#if !scheme}
      <EmptyState title={$t("participation.noScheme.title")} description={$t("participation.noScheme.body")}>
        {#snippet actions()}<Button href={courseGradesHref(current.id)}>{$t("participation.noScheme.action")}</Button>{/snippet}
      </EmptyState>
    {:else if !activeMembers.length}
      <p class="m-0 text-muted">{$t("participation.noStudents")} <a href={courseHref(current.id)} class="text-accent">{$t("participation.toStudents")}</a></p>
    {:else if view === "list"}
      <div class="mb-2 flex flex-wrap items-end gap-x-3 gap-y-2">
        {#if period}
          <Field compact label={$t("participation.period.label")} class="w-full min-w-0 sm:w-56">
            {#snippet children({ id })}
              <Select {id} size="sm" value={period?.id ?? ""} onchange={(e) => selectPeriod(e.currentTarget.value)}>
                {#each periods as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
              </Select>
            {/snippet}
          </Field>
        {/if}
        <div class="flex gap-1" role="group" aria-label={$t("participation.view.label")}>
          <Button iconOnly variant="outlined" severity="secondary" icon={faList} pressed ariaLabel={$t("participation.view.list")} title={$t("participation.view.list")} onClick={() => setView("list")} />
          <Button iconOnly variant="outlined" severity="secondary" icon={faTableCells} pressed={false} ariaLabel={$t("participation.view.seating")} title={$t("participation.view.seating")} onClick={openSeating} />
        </div>
        {#if !readonly}
          <div class="flex gap-1">
            <Button iconOnly variant="outlined" severity="secondary" icon={faChair} ariaLabel={$t("participation.seatingPlans")} title={$t("participation.seatingPlans")} onClick={() => editor?.open()} />
            <Button iconOnly variant="outlined" severity="secondary" icon={faSliders} ariaLabel={$t("participation.symbols.open")} title={$t("participation.symbols.open")} onClick={() => (schemeOpen = true)} />
          </div>
        {/if}
      </div>
      <p class="mt-0 mb-2 text-sm text-muted">
        {#if period}
          {$t("participation.period.range", { from: day(period.participation.from), to: day(period.participation.to) })}
          {#if period.participation.minEntries}· {$t("participation.period.minEntries", { count: period.participation.minEntries })}{/if}
        {:else}
          {$t("participation.period.none")}
        {/if}
      </p>
      <LessonDateBar bind:date={lessonDate}>
        {#if period && !readonly}
          <Button variant="outlined" size="sm" class="ms-auto" onClick={() => void takeOverAll()}>{$t("gradebook.takeOver.takeAll")}</Button>
        {/if}
      </LessonDateBar>
      <ParticipationList {scheme} members={activeMembers} {statsOf} {readonly} padded={noticeShown} onOpen={openSheet} onLog={(id) => log?.open(id)}>
        {#snippet final(studentId, name)}
          {#if period}
            <FinalGradeSelect {scheme} item={period} entry={marks.entryOf(period.id, studentId)} suggestion={statsOf(studentId).suggestion} label={name} disabled={readonly} onPick={(m) => void setFinal(studentId, m)} />
          {/if}
        {/snippet}
      </ParticipationList>
    {/if}
  {/snippet}
</CoursePageFrame>

{#if course && scheme && view === "seating" && activeMembers.length}
  <SeatingFullscreen
    title={period ? `${course.title} · ${period.title}` : course.title}
    bind:date={lessonDate}
    {plans}
    planId={plan?.id}
    onChoosePlan={(id) => void choosePlan(id)}
    onEdit={readonly ? undefined : () => editor?.open()}
    onExit={leaveSeating}
    error={actionError}
  >
    {#snippet status()}
      <SaveStatus status={writer.status} />
      {#if period}<SaveStatus status={marks.status} />{/if}
    {/snippet}
    <SeatingView {plan} members={activeMembers} {statsOf} {readonly} onOpen={openSheet} onEdit={() => editor?.open()} fit="screen" />
    <!-- Inside the cover dialog, so the Undo button is within its focus trap. -->
    <FloatingNotice bind:this={notice} placement="bottom" />
  </SeatingFullscreen>
{/if}
{#if course && scheme}
  <NoteSheet bind:this={sheet} courseId={course.id} {scheme} {writer} onSaved={offer} />
  <StudentLog bind:this={log} {course} {scheme} members={logMembers} {writer} {readonly} />
{/if}
{#if course && schemeOpen}
  <SchemeDialog {course} key={key()} gradebook={data ?? undefined} focus="participation" onSaved={schemeSaved} onClose={() => (schemeOpen = false)} />
{/if}
{#if course}
  <SeatingEditor bind:this={editor} {course} members={activeMembers} key={key()} onSaved={courseSaved} />
{/if}
{#if !(course && scheme && view === "seating" && activeMembers.length)}
  <FloatingNotice bind:this={notice} placement="bottom" />
{/if}
