<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Criterion sheets (issue #387, docs/dev/criterion_sheets.md): the account's library for presentations and projects, and the sheets other accounts share (copy and resync). */
  import { onMount, untrack } from "svelte";
  import { faClipboardList, faCodeBranch } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Menu, MenuItem, PageHeader, PageShell, Spinner, Tabs, actionIcons } from "#lib/components/ui";
  import RubricEditor from "#lib/components/rubrics/RubricEditor.svelte";
  import ForkNetworkList from "#lib/components/forks/ForkNetworkList.svelte";
  import {
    copyCriterionSheet,
    createCriterionSheet,
    deleteCriterionSheet,
    listCriterionSheets,
    listSharedCriterionSheets,
    resyncCriterionSheet,
    setCriterionSheetShared,
    type CriterionSheet,
    type SharedCriterionSheet,
  } from "#lib/api/criterionSheets";
  import { ApiError } from "#lib/api/client";
  import type { RubricContent } from "#lib/db/schema";
  import { emptyRubric, rowsOf } from "#lib/gradebook/rubrics";
  import { downloadRubricPdf } from "#lib/gradebook/rubricPrint";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { awaitSessionReady } from "#lib/stores/session";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import { compareText } from "#lib/utils/listSort";
  import { get } from "svelte/store";
  import { faSchool } from "@fortawesome/free-solid-svg-icons";
  import type { CourseRecord } from "#lib/db/schema";
  import { moduleEnabled, moduleOn } from "#lib/modules/modules";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { sessionStore } from "#lib/stores/session";
  import { courseSheetsHref } from "#lib/utils/links";

  let own = $state.raw<CriterionSheet[] | null>(null);
  let shared = $state.raw<SharedCriterionSheet[] | null>(null);
  let loadError = $state("");
  let actionError = $state("");
  let tab = $state<"own" | "shared">("own");
  let editing = $state.raw<CriterionSheet | null>(null);
  let deleting = $state.raw<CriterionSheet | null>(null);
  let resyncing = $state.raw<CriterionSheet | null>(null);
  let busy = $state(false);
  /** Open courses for "Use in course…" (issue #219); empty without the courses module. */
  let courses = $state.raw<CourseRecord[]>([]);
  /** Whether the shared list was read with sharing on: capabilities may arrive after the first load (#467). */
  let sharedRead = false;

  let sharingOn = $derived(!!$capabilitiesStore?.features.exercise_sharing);
  let sorted = $derived(own ? [...own].sort((a, b) => compareText(a.name, b.name)) : []);

  const message = (err: unknown) => (errorText(err));

  async function refresh() {
    loadError = "";
    try {
      own = await listCriterionSheets();
      sharedRead = sharingOn;
      shared = sharingOn ? await listSharedCriterionSheets() : [];
    } catch (err) {
      loadError = message(err);
    }
  }

  /** A failed course read only hides "Use in course…". */
  async function loadCourses() {
    if (!moduleEnabled("courses")) return;
    try {
      courses = (await courseRepository.getAll(get(sessionStore).sessionKey)).filter((c) => !c.archivedAt).sort((a, b) => compareText(a.title, b.title));
    } catch {
      courses = [];
    }
  }

  onMount(async () => {
    await awaitSessionReady();
    await Promise.all([refresh(), loadCourses()]);
  });

  /** Runs one action with the page's busy state and inline error. */
  async function act(work: () => Promise<void>) {
    busy = true;
    actionError = "";
    try {
      await work();
    } catch (err) {
      actionError = message(err);
    } finally {
      busy = false;
    }
  }

  function put(sheet: CriterionSheet): void {
    own = [...(own ?? []).filter((s) => s.id !== sheet.id), sheet];
  }

  const create = () =>
    act(async () => {
      const content = emptyRubric("points", { grade: $t("rubrics.defaults.grade"), section: $t("rubrics.defaults.section"), row: $t("rubrics.defaults.row") });
      const sheet = await createCriterionSheet($t("rubrics.defaults.name"), content);
      put(sheet);
      editing = sheet;
    });

  const duplicate = (sheet: { name: string; content: RubricContent }) =>
    act(async () => {
      put(await createCriterionSheet($t("rubrics.copyName", { name: sheet.name }), $state.snapshot(sheet.content)));
    });

  const share = (sheet: CriterionSheet, on: boolean) =>
    act(async () => {
      put(await setCriterionSheetShared(sheet.id, on));
    });

  const copy = (sheet: SharedCriterionSheet) =>
    act(async () => {
      put(await copyCriterionSheet(sheet.id));
      tab = "own";
    });

  const resync = (sheet: CriterionSheet, force = false) =>
    act(async () => {
      try {
        put(await resyncCriterionSheet(sheet.id, force));
        resyncing = null;
      } catch (err) {
        // The copy was changed since its last sync: the teacher decides.
        if (!force && err instanceof ApiError && err.status === 409) resyncing = sheet;
        else throw err;
      }
    });

  const remove = () =>
    act(async () => {
      if (!deleting) return;
      await deleteCriterionSheet(deleting.id, { group: newTrashGroup() });
      own = (own ?? []).filter((s) => s.id !== deleting?.id);
      deleting = null;
    });

  const print = (sheet: { name: string; content: RubricContent }) => act(() => downloadRubricPdf([{ title: sheet.name, content: sheet.content }], sheet.name));

  const summary = (content: RubricContent) =>
    `${content.mode === "points" ? $t("rubrics.modePoints") : $t("rubrics.modeGrades")} · ${$t("rubrics.summary", { grades: content.grades.length, rows: content.grades.reduce((n, g) => n + rowsOf(g).length, 0) })}`;

  $effect.pre(() => {
    const on = sharingOn;
    untrack(() => {
      if (on && own !== null && !sharedRead) void refresh();
    });
  });
</script>

<svelte:head>
  <title>{$t("rubrics.title")} — Examance</title>
</svelte:head>

<PageShell width="fluid">
  <PageHeader level="h1" title={$t("rubrics.title")} subtitle={$t("rubrics.subtitle")} helpTopic="rubrics">
    {#snippet actions()}
      <Button icon={actionIcons.add} onClick={create} disabled={!own || busy}>{$t("rubrics.newSheet")}</Button>
    {/snippet}
  </PageHeader>

  {#if actionError}<Alert severity="danger" class="mb-4">{actionError}</Alert>{/if}

  {#if loadError}
    <Alert severity="danger" title={$t("rubrics.loadFailed")} class="mb-4">
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={refresh}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if own === null}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else}
    {#if sharingOn}
      <Tabs class="mb-4" value={tab} onChange={(id) => (tab = id as "own" | "shared")} items={[{ id: "own", label: $t("rubrics.tabs.own"), count: own.length }, { id: "shared", label: $t("rubrics.tabs.shared"), count: shared?.length ?? 0 }]} />
    {/if}

    {#if tab === "own"}
      {#if sorted.length === 0}
        <EmptyState icon={faClipboardList} title={$t("rubrics.emptyTitle")} description={$t("rubrics.emptyBody")}>
          {#snippet actions()}<Button icon={actionIcons.add} onClick={create} disabled={busy}>{$t("rubrics.newSheet")}</Button>{/snippet}
        </EmptyState>
      {:else}
        <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {#each sorted as sheet (sheet.id)}
            <Card class="flex min-w-0 flex-col gap-2">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <h2 class="m-0 min-w-0 flex-1 truncate text-base font-semibold">{sheet.name}</h2>
                {#if sheet.isPublic}<Badge severity="success">{$t("rubrics.shared")}</Badge>{/if}
                {#if sheet.copiedFromId}<Badge>{$t("rubrics.copied")}</Badge>{/if}
                {#if sheet.updateAvailable}<Badge severity="warning">{$t("rubrics.updateAvailable")}</Badge>{/if}
              </div>
              <p class="m-0 text-sm text-muted">{summary(sheet.content)}</p>
              <div class="mt-auto flex flex-wrap gap-1">
                <Button size="sm" variant="outlined" icon={actionIcons.edit} onClick={() => (editing = sheet)}>{$t("rubrics.actions.edit")}</Button>
                <Button size="sm" variant="text" icon={actionIcons.print} disabled={busy} onClick={() => print(sheet)}>{$t("rubrics.actions.print")}</Button>
                <Button size="sm" variant="text" icon={actionIcons.duplicate} disabled={busy} onClick={() => duplicate(sheet)}>{$t("rubrics.actions.duplicate")}</Button>
                {#if $moduleOn("courses") && courses.length}
                  <Menu label={$t("rubrics.actions.useInCourse")} icon={faSchool} showLabel chevron triggerClass="text-sm">
                    {#each courses as course (course.id)}<MenuItem href={courseSheetsHref(course.id, { use: sheet.id })}>{course.title}</MenuItem>{/each}
                  </Menu>
                {/if}
                {#if sheet.updateAvailable}
                  <Button size="sm" variant="text" icon={actionIcons.compile} disabled={busy} onClick={() => resync(sheet)}>{$t("rubrics.actions.resync")}</Button>
                {/if}
                {#if sheet.isPublic}
                  <Button size="sm" variant="text" icon={actionIcons.share} disabled={busy} onClick={() => share(sheet, false)}>{$t("rubrics.actions.unshare")}</Button>
                {:else if sharingOn}
                  <Button size="sm" variant="text" icon={actionIcons.share} disabled={busy} onClick={() => share(sheet, true)}>{$t("rubrics.actions.share")}</Button>
                {/if}
                <Button size="sm" variant="text" severity="danger" icon={actionIcons.delete} disabled={busy} onClick={() => (deleting = sheet)}>{$t("rubrics.actions.delete")}</Button>
              </div>
            </Card>
          {/each}
        </div>
      {/if}
    {:else if (shared ?? []).length === 0}
      <p class="text-muted">{$t("rubrics.sharedEmpty")}</p>
    {:else}
      <!-- Grouped by fork network (issue #251); a sheet's network never names anyone. -->
      <ForkNetworkList items={shared ?? []} networkOf={(s) => s.network} keyOf={(s) => s.id}>
        {#snippet item(sheet, role)}
          <Card class="flex min-w-0 flex-col gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <h2 class="m-0 min-w-0 flex-1 truncate text-base font-semibold">{sheet.name}</h2>
              {#if role === "fork"}<Badge icon={faCodeBranch}>{$t("forks.fork")}</Badge>{/if}
            </div>
            <p class="m-0 text-sm text-muted">{summary(sheet.content)}</p>
            <div class="mt-auto flex flex-wrap gap-1">
              <Button size="sm" variant="outlined" icon={actionIcons.add} disabled={busy} onClick={() => copy(sheet)}>{$t("rubrics.actions.copy")}</Button>
              <Button size="sm" variant="text" icon={actionIcons.print} disabled={busy} onClick={() => print(sheet)}>{$t("rubrics.actions.print")}</Button>
            </div>
          </Card>
        {/snippet}
      </ForkNetworkList>
    {/if}
  {/if}
</PageShell>

{#if editing}
  <RubricEditor sheet={editing} onSaved={put} onClose={() => (editing = null)} />
{/if}

<ConfirmDialog
  open={!!deleting}
  title={$t("rubrics.deleteTitle")}
  message={$t("rubrics.deleteMessage", { name: deleting?.name ?? "", days: TRASH_DAYS })}
  confirmText={$t("rubrics.actions.delete")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={remove}
  onCancel={() => (deleting = null)}
/>

<ConfirmDialog
  open={!!resyncing}
  title={$t("rubrics.resyncTitle")}
  message={$t("rubrics.resyncMessage")}
  confirmText={$t("rubrics.resyncConfirm")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={() => resyncing && resync(resyncing, true)}
  onCancel={() => (resyncing = null)}
/>
