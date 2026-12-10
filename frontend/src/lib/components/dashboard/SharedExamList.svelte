<script lang="ts">
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { faCodeBranch, faEye } from "@fortawesome/free-solid-svg-icons";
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
  import { fmt } from "#lib/utils/format";
  import { Alert, Badge, Button, Card, EmptyState, Spinner, TextInput, actionIcons } from "#lib/components/ui";
  import ForkNetworkList from "#lib/components/forks/ForkNetworkList.svelte";
  import PreviewHost from "#lib/components/common/PreviewHost.svelte";

  /** The exams list's "Shared by others" tab (issue #251): other accounts' shared exams grouped by fork network, read only; preview, or copy one into the own exams as a fork. */
  let items = $state.raw<SharedExamSummary[]>([]);
  let search = $state("");
  let loading = $state(true);
  let loadError = $state("");
  let copyError = $state("");
  let copyingId = $state("");
  let seq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  async function load(): Promise<void> {
    const mine = ++seq;
    loading = true;
    loadError = "";
    try {
      // Searched on the server, which keeps a network whole when any member matches.
      const found = await listSharedExams(search);
      if (mine === seq) items = found;
    } catch (err) {
      if (mine === seq) loadError = apiErrorMessage(err, translate("examSharing.list.loadFailed"));
    } finally {
      if (mine === seq) loading = false;
    }
  }

  function onSearch(): void {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void load(), 300);
  }

  onMount(() => {
    void load();
    return () => clearTimeout(searchTimer);
  });

  const titleOf = (item: SharedExamSummary) => item.exam.title || translate("dashboard.examList.untitledExam");

  // Read-only preview: the context comes from the shared endpoint, never Dexie, and nothing is written back.
  const preview = createPreviewFlow<SharedExamSummary>({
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

  function facts(item: SharedExamSummary): string[] {
    const exam = item.exam;
    return [
      exam.testart,
      exam.fach,
      exam.grade || exam.klasse,
      $t("examSharing.list.exercises", { count: item.exerciseCount }),
      $t("examSharing.list.points", { points: $fmt.number(item.totalPoints) }),
      item.versionLabels.length > 1 ? $t("examSharing.list.versions", { labels: item.versionLabels.join(", ") }) : "",
    ].filter((part): part is string => !!part);
  }
</script>

<div class="flex min-w-0 flex-col gap-4">
  <div class="max-w-form">
    <TextInput type="search" bind:value={search} placeholder={$t("examSharing.list.searchPlaceholder")} aria-label={$t("examSharing.list.searchPlaceholder")} oninput={onSearch} />
  </div>
  {#if loadError}<Alert severity="danger">{loadError}</Alert>{/if}
  {#if copyError}<Alert severity="danger" onDismiss={() => (copyError = "")}>{copyError}</Alert>{/if}

  {#if loading && items.length === 0}
    <div class="flex items-center gap-2 p-6 text-muted"><Spinner />{$t("dashboard.examList.loading")}</div>
  {:else if items.length === 0 && !loadError}
    <Card>
      <EmptyState title={search.trim() ? $t("examSharing.list.noResults") : $t("examSharing.list.empty")} />
    </Card>
  {:else}
    <div class="flex min-w-0 flex-col" aria-busy={loading}>
      <ForkNetworkList {items} networkOf={(item) => item.network} keyOf={(item) => item.id}>
        {#snippet item(entry, role)}
          <Card class="flex min-w-0 flex-col gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <h2 class="m-0 min-w-0 flex-1 truncate text-base font-semibold">{titleOf(entry)}</h2>
              {#if role === "fork"}<Badge icon={faCodeBranch}>{$t("forks.fork")}</Badge>{/if}
            </div>
            <p class="m-0 text-sm text-muted">{facts(entry).join(" · ")}</p>
            <p class="m-0 text-sm text-muted">
              {[$t("examSharing.list.sharedBy", { email: entry.sharedByEmail }), entry.network?.forkedFromEmail ? $t("forks.forkedFrom", { email: entry.network.forkedFromEmail }) : ""].filter(Boolean).join(" · ")}
            </p>
            <div class="mt-auto flex flex-wrap gap-1">
              <Button size="sm" variant="outlined" severity="secondary" icon={faEye} onClick={() => preview.open(entry)}>{$t("common.preview")}</Button>
              <Button size="sm" variant="outlined" icon={actionIcons.add} loading={copyingId === entry.id} disabled={!!copyingId} onClick={() => copy(entry)}>
                {copyingId === entry.id ? $t("examSharing.list.copying") : $t("examSharing.list.copy")}
              </Button>
            </div>
          </Card>
        {/snippet}
      </ForkNetworkList>
    </div>
  {/if}
</div>

<PreviewHost flow={preview} kind="exam" />
