<script lang="ts">
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { faCodeBranch, faCopy, faEye } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { copySharedExam, listSharedExams, type SharedExamSummary } from "#lib/api/examSharing";
  import { buildExamItems } from "#lib/exam/examContext";
  import { compileExamPreview } from "#lib/exam/examPreview";
  import { loadSharedExamCompileContext } from "#lib/grading/omrTemplatePrep";
  import { scheduleExamMirror } from "#lib/services/examSync";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { createPreviewFlow } from "#lib/stores/previewFlow";
  import { sessionStore } from "#lib/stores/session";
  import type { NetworkRole } from "#lib/sharing/forkNetwork";
  import { createExpandSet } from "#lib/utils/expandSet";
  import { fmt } from "#lib/utils/format";
  import { countActiveFilters, facetOptions, filterSections, matchesQuery, uniqueSorted } from "#lib/utils/listFilter";
  import { Alert, Badge, Button, Card, EmptyState, ExpandableCard, FilterLayout, Spinner } from "#lib/components/ui";
  import ListFilterPanel from "#lib/components/common/ListFilterPanel.svelte";
  import ExamSummary from "#lib/components/exam/ExamSummary.svelte";
  import ForkNetworkList from "#lib/components/forks/ForkNetworkList.svelte";
  import PreviewHost from "#lib/components/common/PreviewHost.svelte";

  /** The exams list's "Shared by others" tab (issue #251): other accounts' shared exams grouped by fork network, filtered here like the library's shared tab; read only, preview or copy one into the own exams as a fork. */
  let items = $state.raw<SharedExamSummary[]>([]);
  let loading = $state(true);
  let loadError = $state("");
  let copyError = $state("");
  let copyingId = $state("");
  let searchQuery = $state("");
  let selectedGrade = $state("ALL");
  let selectedSubject = $state("ALL");
  let selectedTestart = $state("ALL");

  const expanded = createExpandSet();
  const rootOf = (item: SharedExamSummary) => item.network?.rootId ?? `item:${item.id}`;
  const gradeOf = (item: SharedExamSummary) => item.exam.grade || item.exam.klasse;

  let availableGrades = $derived(uniqueSorted(items, gradeOf));
  let availableSubjects = $derived(uniqueSorted(items, (item) => item.exam.fach));
  // Everything but the testart pills' own filter, so their counts follow the other filters.
  let beforeTestart = $derived(items.filter((item) => {
    const exam = item.exam;
    return (
      (selectedGrade === "ALL" || gradeOf(item) === selectedGrade) &&
      (selectedSubject === "ALL" || exam.fach === selectedSubject) &&
      matchesQuery(searchQuery, exam.title, exam.grade, exam.klasse, exam.fach, exam.testart, exam.topic, item.sharedByEmail)
    );
  }));
  let testartOptions = $derived(facetOptions(beforeTestart, (item) => item.exam.testart, selectedTestart));
  // Like the server search: a network stays whole when any member matches.
  let shown = $derived.by(() => {
    const matched = selectedTestart === "ALL" ? beforeTestart : beforeTestart.filter((item) => item.exam.testart === selectedTestart);
    const roots = new Set(matched.map(rootOf));
    return items.filter((item) => roots.has(rootOf(item)));
  });
  let activeFilterCount = $derived(countActiveFilters(searchQuery, selectedGrade, selectedSubject, selectedTestart));
  let filterRail = $derived(filterSections({
    search: searchQuery,
    grade: { options: availableGrades, selected: selectedGrade },
    subject: { options: availableSubjects, selected: selectedSubject },
    pills: { options: testartOptions, selected: selectedTestart, labelKey: "common.filters.testart" },
  }));

  async function load(): Promise<void> {
    loading = true;
    loadError = "";
    try {
      items = await listSharedExams();
      expanded.prune(items.map((item) => item.id));
    } catch (err) {
      loadError = apiErrorMessage(err, translate("examSharing.list.loadFailed"));
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void load();
  });

  const titleOf = (item: SharedExamSummary) => item.exam.title || translate("dashboard.examList.untitledExam");

  // Read-only preview: the context comes from the shared endpoint, never Dexie, and nothing is written back.
  const examPreview = createPreviewFlow<SharedExamSummary>({
    kind: "exam",
    idOf: (item) => item.id,
    titleOf,
    compile: async (item, onStatus, onAngabe) => {
      const ctx = await loadSharedExamCompileContext(item.id);
      return compileExamPreview({ ...ctx, examItems: buildExamItems(ctx.exercises, ctx.mcGroups), key: get(sessionStore).sessionKey, onStatus, onAngabe });
    },
  });

  /** Forks the exam into the own exams and opens it; the mirror picks it up once idle. */
  async function copy(item: SharedExamSummary): Promise<void> {
    copyingId = item.id;
    copyError = "";
    try {
      const exam = await copySharedExam(item.id);
      emitExamChanged(exam.id);
      scheduleExamMirror(get(sessionStore).sessionKey);
      await goto(`/exam/${exam.id}`);
    } catch (err) {
      copyError = apiErrorMessage(err, translate("examSharing.list.copyFailed"));
    } finally {
      copyingId = "";
    }
  }

  const previewPill = "rounded-xl border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted";
</script>

{#snippet card(entry: SharedExamSummary, role: NetworkRole)}
  {@const several = entry.versionLabels.length > 1}
  <ExpandableCard title={titleOf(entry)} expanded={!!$expanded[entry.id]} onToggle={() => expanded.toggle(entry.id)}>
    {#snippet badges()}
      <ExamSummary exam={entry.exam} part="badges" />
      <Badge severity="primary">{$t("examSharing.list.points", { points: $fmt.number(entry.totalPoints) })}</Badge>
      <Badge severity="contrast">{$t("examSharing.list.sharedBy", { email: entry.sharedByEmail })}</Badge>
      {#if role === "fork"}<Badge icon={faCodeBranch}>{$t("forks.fork")}</Badge>{/if}
      {#if entry.network?.forkedFromEmail}<Badge>{$t("forks.forkedFrom", { email: entry.network.forkedFromEmail })}</Badge>{/if}
    {/snippet}

    {#snippet preview()}
      <span class={previewPill}>{$t("examSharing.list.exercises", { count: entry.exerciseCount })}</span>
      {#if several}<span class={previewPill}>{$t("examSharing.list.versions", { labels: entry.versionLabels.join(", ") })}</span>{/if}
    {/snippet}

    {#snippet body()}
      <div class="flex flex-wrap gap-x-6 gap-y-1 text-sm text-content">
        {#if entry.exam.datum}<span>{$t("dashboard.examList.dateLabel", { date: entry.exam.datum })}</span>{/if}
        <span>{$t("examSharing.list.exercises", { count: entry.exerciseCount })}</span>
        {#if several}<span>{$t("examSharing.list.versions", { labels: entry.versionLabels.join(", ") })}</span>{/if}
      </div>
    {/snippet}

    {#snippet footer()}
      <Button size="sm" variant="outlined" severity="secondary" icon={faEye} onClick={() => examPreview.open(entry)}>{$t("common.preview")}</Button>
      <Button size="sm" icon={faCopy} loading={copyingId === entry.id} disabled={!!copyingId && copyingId !== entry.id} onClick={() => copy(entry)}>
        {$t("examSharing.list.copy")}
      </Button>
    {/snippet}
  </ExpandableCard>
{/snippet}

<FilterLayout
  title={$t("dashboard.header.filtersTitle")}
  toggleLabel={$t("dashboard.header.showFilters")}
  activeCount={activeFilterCount}
  sections={filterRail}
  busy={loading && items.length > 0}
>
  {#snippet filters({ close })}
    <ListFilterPanel
      bind:searchQuery
      bind:selectedGrade
      bind:selectedSubject
      searchPlaceholder={$t("examSharing.list.searchPlaceholder")}
      gradeOptions={availableGrades}
      subjectOptions={availableSubjects}
      pillOptions={testartOptions}
      pillSelected={selectedTestart}
      pillAllLabel={$t("dashboard.filterBar.allTestarts", { count: beforeTestart.length })}
      onPillSelect={(value) => {
        selectedTestart = value;
        close();
      }}
    />
  {/snippet}

  <div class="flex min-w-0 flex-col gap-4">
    {#if loadError}<Alert severity="danger">{loadError}</Alert>{/if}
    {#if copyError}<Alert severity="danger" onDismiss={() => (copyError = "")}>{copyError}</Alert>{/if}

    {#if loading && items.length === 0}
      <div class="flex items-center gap-2 p-6 text-muted"><Spinner />{$t("dashboard.examList.loading")}</div>
    {:else if shown.length === 0}
      {#if !loadError}
        <Card>
          <EmptyState title={items.length > 0 ? $t("examSharing.list.noResults") : $t("examSharing.list.empty")} />
        </Card>
      {/if}
    {:else}
      <ForkNetworkList items={shown} networkOf={(item) => item.network} keyOf={(item) => item.id} item={card} />
    {/if}
  </div>
</FilterLayout>

<PreviewHost flow={examPreview} kind="exam" />
