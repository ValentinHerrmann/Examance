<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** One presentation or project (issue #387, docs/dev/criterion_sheets.md): the items of one use of a criterion sheet on their own page, with tabs for the sheet, the plan (groups, order, dates, topics), grading, results and settings. Planned before the first grade, graded on the day. Lives in the course's Criterion sheets tab (issue #219), not in the gradebook. */
  import { moduleOn } from "#lib/modules/modules";
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faCalendarDays, faChartColumn, faClipboardCheck, faFileLines, faGear, faPaperPlane } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { Alert, Button, PageHeader, PageShell, SaveStatus, Spinner, Tabs } from "#lib/components/ui";
  import { getCriterionSheet, type CriterionSheet } from "#lib/api/criterionSheets";
  import { isActive } from "#lib/courses/courseRoster";
  import type { GradeEntryRecord, GradeItemRecord } from "#lib/db/schema";
  import { loadGradebook, type GradebookData } from "#lib/gradebook/gradebookData";
  import { resheetItems } from "#lib/gradebook/sheetUse";
  import { diffRubric } from "#lib/gradebook/rubricDiff";
  import { courseStartYear } from "#lib/gradebook/schemes";
  import { MarkWriter } from "#lib/gradebook/markWriter.svelte";
  import { planRows } from "#lib/gradebook/sheetPlan";
  import { syncNotice, syncSignup, type SignupLinkState } from "#lib/gradebook/teamSignupSync";
  import { gradedStudents } from "#lib/gradebook/teamRegrade";
  import { featuresStore } from "#lib/stores/capabilities";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { newTrashGroup } from "#lib/trash/group";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { courseSheetsHref, sheetUseHref, type SheetUseTab } from "#lib/utils/links";
  import { compareText } from "#lib/utils/listSort";
  import GradeTab, { type GradeTarget } from "#lib/components/sheetUse/GradeTab.svelte";
  import PlanTab from "#lib/components/sheetUse/PlanTab.svelte";
  import ResultsTab from "#lib/components/sheetUse/ResultsTab.svelte";
  import SendTab from "#lib/components/sheetUse/SendTab.svelte";
  import ItemSettingsTab from "#lib/components/gradebook/ItemSettingsTab.svelte";
  import SheetOutputs from "#lib/components/sheetUse/SheetOutputs.svelte";
  import SheetTab from "#lib/components/sheetUse/SheetTab.svelte";
  import { activeSeatingPlan } from "#lib/participation/seating";

  const TABS: readonly SheetUseTab[] = ["sheet", "plan", "grade", "results", "send", "settings"];
  const ICONS = { sheet: faFileLines, plan: faCalendarDays, grade: faClipboardCheck, results: faChartColumn, send: faPaperPlane, settings: faGear } as const;

  let courseId = $derived(page.params.id ?? "");
  let group = $derived(page.params.group ?? "");
  let data = $state.raw<GradebookData | null>(null);
  let loadError = $state("");
  let target = $state.raw<GradeTarget | null>(null);
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;
  // The scheme is read when a write runs, so the declaration order below does not matter.
  const writer = new MarkWriter(key, entriesChanged, () => scheme ?? null);

  let course = $derived(data?.course);
  let scheme = $derived(course?.gradingScheme);
  let readonly = $derived(!!course?.archivedAt);
  let items = $derived.by(() => {
    const order = (i: GradeItemRecord) => i.rubric?.content.grades.findIndex((g) => g.id === i.rubric?.gradeId) ?? 0;
    return (data?.items ?? []).filter((i) => i.rubric && (i.rubricGroup ?? i.id) === group).sort((a, b) => order(a) - order(b));
  });
  let members = $derived(
    (data?.members ?? [])
      .filter((m) => isActive(m.enrolment))
      .sort((a, b) => (a.enrolment.classPosition ?? 1e9) - (b.enrolment.classPosition ?? 1e9) || compareText(a.student.studentName ?? "", b.student.studentName ?? ""))
  );
  let rows = $derived(items[0] ? planRows({ teams: items[0].teams ?? [], schedule: items[0].schedule ?? [] }, members.map((m) => m.student.id)) : []);
  let graded = $derived(writer.entries.some((e) => items.some((i) => i.id === e.itemId)));
  let title = $derived(items[0]?.rubric?.sheetName ?? items[0]?.title ?? "");
  // Sending filled sheets belongs to the result-sharing app module (issue #219).
  let tabs = $derived(TABS.filter((id) => id !== "send" || $moduleOn("result_sharing")));
  let tab = $derived.by<SheetUseTab>(() => {
    const asked = page.url.searchParams.get("tab") as SheetUseTab | null;
    if (asked && tabs.includes(asked)) return asked;
    return graded ? "grade" : "plan";
  });

  async function load(id: string) {
    const isStale = guard.begin();
    data = null;
    loadError = "";
    try {
      await awaitSessionReady();
      const loaded = await loadGradebook(id, key());
      if (isStale()) return;
      if (!loaded) {
        loadError = $t("courses.detail.notFound");
        return;
      }
      data = loaded;
      writer.reset(loaded.entries, loaded.stored);
    } catch (err) {
      if (!isStale()) loadError = errorText(err);
    }
  }

  function entriesChanged(_item: GradeItemRecord, entries: GradeEntryRecord[]) {
    if (data) data = { ...data, entries };
  }

  function itemsSaved(next: readonly GradeItemRecord[]) {
    if (!data) return;
    const byId = new Map(next.map((i) => [i.id, i]));
    data = { ...data, items: [...data.items.map((i) => byId.get(i.id) ?? i), ...next.filter((i) => !data?.items.some((x) => x.id === i.id))] };
  }

  /** Another sheet, or (the chosen changes of) the newer version of this one (#437): the columns follow, *dormant* rows stop counting and given results are recalculated. */
  async function applySheet(sheet: CriterionSheet, dormant: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> = new Map()) {
    if (!scheme || !data) return;
    const { items: next, removed } = resheetItems(items, sheet, scheme);
    await saveColumns(next, removed);
    await writer.resheet(next, dormant);
  }

  /** Weights or factors set for this use (#437): the columns are stored, given results are recalculated. */
  async function applyWeights(next: GradeItemRecord[]) {
    await saveColumns(next, []);
    await writer.resheet(next);
  }

  async function saveColumns(next: readonly GradeItemRecord[], removed: readonly GradeItemRecord[]) {
    if (!data) return;
    for (const item of next) await gradeItemRepository.save(item, key()); // NOSONAR: one column at a time
    const group = newTrashGroup();
    for (const item of removed) await gradeItemRepository.delete(item.id, { group }, course?.title); // NOSONAR: as above
    data = { ...data, items: [...data.items.filter((i) => !removed.some((r) => r.id === i.id) && !next.some((n) => n.id === i.id)), ...next], stored: new Set([...data.stored, ...next.map((i) => i.id)]) };
    writer.reset(data.entries.filter((e) => !removed.some((r) => r.id === e.itemId)), data.stored);
  }

  /** The use's sheet as the library has it now (#437); null when it is gone or not loaded. */
  let library = $state.raw<CriterionSheet | null>(null);
  let libraryFor = "";
  let snapshot = $derived(items[0]?.rubric);
  let changes = $derived(library && snapshot && library.id === snapshot.sheetId ? diffRubric(snapshot.content, library.content, snapshot.adjusted) : []);

  let notable = $derived(changes.filter((c) => !c.adjusted).length);

  async function loadLibrary(sheetId: string) {
    library = null;
    try {
      const sheet = await getCriterionSheet(sheetId);
      if (libraryFor === sheetId) library = sheet;
    } catch {
      // A deleted or unreachable library sheet only means no update notice.
    }
  }

  /** A column's settings changed (a scale change may have converted its grades). */
  function settingsSaved(item: GradeItemRecord, entries: GradeEntryRecord[]) {
    itemsSaved([item]);
    if (!data) return;
    data = { ...data, entries };
    writer.reset(entries, data.stored);
  }

  /** The team sign-up link (#434): undefined while loading, null when none. */
  let signup = $state.raw<SignupLinkState | null | undefined>(undefined);
  let signupError = $state("");
  let signupNotice = $state("");
  /** Bumped when teams from the link joined the plan, so the plan editor starts from them. */
  let planVersion = $state(0);
  let signupFor = "";

  /** Opening the use adds the teams students submitted to the plan and deletes them on the server. */
  async function syncSignupOnOpen(at: string) {
    signup = undefined;
    signupError = "";
    signupNotice = "";
    try {
      const synced = await syncSignup({ courseId, courseTitle: course?.title ?? "", group, title, items, members, gradedIds: gradedStudents(items, writer.entries), key: key() });
      if (signupFor !== at) return;
      if (synced?.added.length) {
        itemsSaved(synced.items);
        planVersion++;
      }
      signupNotice = syncNotice(synced);
      if (synced?.error) throw synced.error;
      signup = synced?.state ?? null;
    } catch (err) {
      if (signupFor === at) signupError = apiErrorMessage(err, translate("gradebook.signup.failed"));
    }
  }

  function setTab(next: string, at: { slot?: string; student?: string } = {}) {
    void goto(sheetUseHref(courseId, group, { tab: next as SheetUseTab, ...at }), { replace: true });
  }

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });

  $effect.pre(() => {
    const sheetId = snapshot?.sheetId ?? "";
    if (!sheetId || sheetId === libraryFor) return;
    libraryFor = sheetId;
    untrack(() => void loadLibrary(sheetId));
  });

  $effect.pre(() => {
    const at = `${courseId}/${group}`;
    const ready = !!data && items.length > 0 && !readonly && $featuresStore.student_signup === true && $moduleOn("team_signup");
    if (!ready || at === signupFor) return;
    signupFor = at;
    untrack(() => void syncSignupOnOpen(at));
  });
</script>

<svelte:head>
  <title>{title || $t("gradebook.sheetUse.title")} — Examance</title>
</svelte:head>

<PageShell width="fluid">
  {#if loadError}
    <Alert severity="danger" title={$t("gradebook.loadFailed")}>
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={() => load(courseId)}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if !data || !course}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else if !scheme || !items.length}
    <Alert severity="warning" title={$t("gradebook.sheetUse.missing")}>
      <a href={courseSheetsHref(courseId)} class="text-accent">{$t("gradebook.sheetUse.back")}</a>
    </Alert>
  {:else}
    <PageHeader level="h1" {title} context={course.title} back={{ href: courseSheetsHref(courseId), label: $t("gradebook.sheetUse.back") }} helpTopic="rubrics">
      {#snippet actions()}
        <SaveStatus status={writer.status} />
        <SheetOutputs {title} {scheme} {items} {members} {rows} {writer} target={tab === "grade" ? target : null} />
      {/snippet}
    </PageHeader>
    {#if readonly}<Alert severity="info" class="mb-4">{$t("courses.detail.archivedNote")}</Alert>{/if}
    <Tabs class="mb-4" compact value={tab} label={title} onChange={(id) => setTab(id)} items={tabs.map((id) => ({ id, label: $t(`gradebook.sheetUse.tabs.${id}`), icon: ICONS[id], count: id === "sheet" && notable && !readonly ? notable : undefined }))} />

    <div class="@container flex min-h-0 flex-1 flex-col">
      {#if signupNotice}<Alert severity="success" class="mb-3">{signupNotice}</Alert>{/if}
      {#if tab === "sheet"}
        <SheetTab {items} {graded} {readonly} {library} {changes} entries={writer.entries} {members} scale={scheme?.scale} onLibrary={(sheet) => (library = sheet)} onApply={applySheet} onWeights={applyWeights} />
      {:else if tab === "plan"}
        {#key `${group}:${planVersion}`}<PlanTab {items} {members} {readonly} {title} courseTitle={course.title} seating={$moduleOn("seating_plans") ? activeSeatingPlan(course.seatingPlans, course.activeSeatingPlanId) : undefined} seatNames={course.seatNames} keyOf={key} onSaved={itemsSaved} {courseId} {group} {signup} {signupError} onSignup={(state) => (signup = state)} onNotice={(text) => (signupNotice = text)} {writer} />{/key}
      {:else if tab === "grade"}
        {#key `${page.url.searchParams.get("slot")}|${page.url.searchParams.get("student")}`}
          <GradeTab {scheme} {items} {members} {rows} {writer} startSlot={page.url.searchParams.get("slot") ?? undefined} startStudent={page.url.searchParams.get("student") ?? undefined} bind:target onPlan={() => setTab("plan")} />
        {/key}
      {:else if tab === "results"}
        <ResultsTab {scheme} {items} {members} {rows} {writer} onOpen={(student) => setTab("grade", { student })} />
      {:else if tab === "send"}
        {#key group}<SendTab {courseId} courseTitle={course.title} {group} {title} {scheme} {items} {members} {rows} {writer} />{/key}
      {:else}
        <ItemSettingsTab courseTitle={course.title} {scheme} startYear={courseStartYear(course)} {items} {members} entries={writer.entries} keyOf={key} onSaved={settingsSaved} onDeleted={() => void goto(courseSheetsHref(courseId))} />
      {/if}
    </div>
  {/if}
</PageShell>
