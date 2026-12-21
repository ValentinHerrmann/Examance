<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** A course's criterion-sheet uses (issue #219, docs/dev/criterion_sheets.md): presentations and projects graded with a sheet, without the gradebook; New starts one from the library, `?use=<sheet>` preselects a sheet and `?sheet=<scope>` (bounce forward) opens a use's Send tab. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faChevronRight, faClipboardList, faSliders } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, EmptyState, Icon, Card, actionIcons } from "#lib/components/ui";
  import CoursePageFrame from "#lib/components/courses/CoursePageFrame.svelte";
  import NewGradeSheet from "#lib/components/gradebook/NewGradeSheet.svelte";
  import SchemeDialog from "#lib/components/gradebook/SchemeDialog.svelte";
  import { isActive } from "#lib/courses/courseRoster";
  import { courseYearsText } from "#lib/courses/rollover";
  import { sheetScopeKey } from "#lib/crypto/stickerKey";
  import type { CourseRecord, GradeItemRecord } from "#lib/db/schema";
  import { loadGradebook, type GradebookData } from "#lib/gradebook/gradebookData";
  import { entryLookup, gradeUnits, studentDone } from "#lib/gradebook/openSets";
  import { courseStartYear } from "#lib/gradebook/schemes";
  import { moduleOn } from "#lib/modules/modules";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { fmt } from "#lib/utils/format";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { compareText } from "#lib/utils/listSort";
  import { courseHref, sheetUseHref } from "#lib/utils/links";

  let courseId = $derived(page.params.id ?? "");
  let data = $state.raw<GradebookData | null>(null);
  let missing = $state(false);
  let loadError = $state("");
  let schemeOpen = $state(false);
  let newOpen = $state(false);
  /** The library sheet "Use in course…" asked for. */
  let preselect = $state("");
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;

  let course = $derived(data?.course);
  let scheme = $derived(course?.gradingScheme);
  let readonly = $derived(!!course?.archivedAt);
  let activeIds = $derived((data?.members ?? []).filter((m) => isActive(m.enrolment)).map((m) => m.student.id));
  /** One row per use, newest first, with how many active students are fully graded. */
  let uses = $derived.by(() => {
    if (!data) return [];
    const entryOf = entryLookup(data.entries);
    return [...gradeUnits(data.items.filter((i) => i.rubric))]
      .map(([group, unit]) => ({ group, first: unit[0], graded: activeIds.filter((id) => studentDone(unit, entryOf, id)).length }))
      .sort((a, b) => compareText(b.first.date ?? "", a.first.date ?? ""));
  });

  async function load(id: string) {
    const isStale = guard.begin();
    data = null;
    loadError = "";
    missing = false;
    try {
      await awaitSessionReady();
      const loaded = await loadGradebook(id, key());
      if (isStale()) return;
      if (loaded) data = loaded;
      else missing = true;
    } catch (err) {
      if (!isStale()) loadError = errorText(err);
    }
  }

  /** A bounce forward names a use only by its scope key (issue #427): open its Send tab, else drop the parameter. */
  async function openSentSheet(items: readonly GradeItemRecord[], scope: string) {
    for (const group of gradeUnits(items.filter((i) => i.rubric)).keys()) {
      if ((await sheetScopeKey(group)) === scope) return goto(sheetUseHref(courseId, group, { tab: "send" }), { replace: true }); // NOSONAR: one key at a time, stops at the match
    }
    return dropParam("sheet");
  }

  function dropParam(name: string) {
    const url = new URL(page.url.href);
    url.searchParams.delete(name);
    return goto(url, { replace: true });
  }

  /** A sheet's items are stored at once (they are columns before the first grade), then their page opens on the plan. */
  async function startRubric(items: GradeItemRecord[]) {
    newOpen = false;
    if (!items.length) return;
    try {
      for (const item of items) await gradeItemRepository.save(item, key()); // NOSONAR: one item at a time
      await goto(sheetUseHref(courseId, items[0].rubricGroup ?? items[0].id, { tab: "plan" }));
    } catch (err) {
      loadError = errorText(err);
    }
  }

  function schemeSaved(next: CourseRecord) {
    schemeOpen = false;
    if (data) data = { ...data, course: next };
  }

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });

  // "Use in course…" from the library lands here with ?use=<sheet>: open New on that sheet once, then drop the parameter.
  $effect.pre(() => {
    const sheet = page.url.searchParams.get("use");
    if (!sheet || !data) return;
    untrack(() => {
      if (scheme && !readonly) {
        preselect = sheet;
        newOpen = true;
      }
      void dropParam("use");
    });
  });

  // A bounce forward lands here with ?sheet=<scope key>.
  $effect.pre(() => {
    const scope = page.url.searchParams.get("sheet");
    const d = data;
    if (!scope || !d) return;
    untrack(() => void openSentSheet(d.items, scope));
  });
</script>

<CoursePageFrame {courseId} course={data?.course} loading={!data && !missing} {loadError} errorTitle={$t("gradebook.loadFailed")} fallbackTitle={$t("gradebook.sheetList.title")} active="sheets" subtitle={course && courseYearsText(course)} helpTopic="rubrics" onRetry={() => load(courseId)}>
  {#snippet actions()}
    {#if scheme && !readonly}
      <Button size="sm" icon={actionIcons.add} onClick={() => (newOpen = true)} disabled={!activeIds.length}>{$t("gradebook.sheetList.new")}</Button>
      <!-- The gradebook tab holds the scale otherwise; without it the scale is set here. -->
      {#if !$moduleOn("gradebook")}<Button size="sm" variant="outlined" icon={faSliders} onClick={() => (schemeOpen = true)}>{$t("gradebook.sheetList.scheme")}</Button>{/if}
    {/if}
  {/snippet}
  {#if data}
    {#if !scheme}
      <EmptyState title={$t("gradebook.empty.title")} description={$t("gradebook.empty.body")}>
        {#snippet actions()}
          {#if !readonly}<Button icon={faSliders} onClick={() => (schemeOpen = true)}>{$t("gradebook.empty.choose")}</Button>{/if}
        {/snippet}
      </EmptyState>
    {:else if !activeIds.length}
      <Card variant="bordered" padded={false}>
        <p class="m-4 text-muted">{$t("gradebook.noStudents")} <a href={courseHref(courseId)} class="text-accent">{$t("gradebook.toStudents")}</a></p>
      </Card>
    {:else if !uses.length}
      <EmptyState icon={faClipboardList} title={$t("gradebook.sheetList.emptyTitle")} description={$t("gradebook.sheetList.emptyBody")}>
        {#snippet actions()}
          {#if !readonly}<Button icon={actionIcons.add} onClick={() => (newOpen = true)}>{$t("gradebook.sheetList.new")}</Button>{/if}
        {/snippet}
      </EmptyState>
    {:else}
      <Card variant="bordered" padded={false}>
        <ul class="m-0 flex list-none flex-col p-0">
          {#each uses as use (use.group)}
            <li class="border-b border-line last:border-b-0">
              <a href={sheetUseHref(courseId, use.group)} class="flex min-h-11 min-w-0 items-center gap-3 px-4 py-2 text-content no-underline hover:bg-surface-inset focus-visible:outline-2">
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate font-semibold">{use.first.rubric?.sheetName || use.first.title || $t(`gradebook.types.${use.first.type ?? "other"}`)}</span>
                  <span class="truncate text-sm text-muted">{[$t(`gradebook.types.${use.first.type ?? "other"}`), use.first.date && $fmt.date(use.first.date)].filter(Boolean).join(" · ")}</span>
                </span>
                <span class="shrink-0 text-sm text-muted">{$t("gradebook.sheetList.progress", { graded: use.graded, total: activeIds.length })}</span>
                <Icon icon={faChevronRight} class="shrink-0 text-xs text-muted" />
              </a>
            </li>
          {/each}
        </ul>
      </Card>
    {/if}
  {/if}
</CoursePageFrame>

{#if schemeOpen && course}
  <SchemeDialog {course} key={key()} gradebook={data ?? undefined} onSaved={schemeSaved} onClose={() => (schemeOpen = false)} />
{/if}
{#if newOpen && course && scheme}
  <NewGradeSheet
    courseId={course.id}
    {scheme}
    startYear={courseStartYear(course)}
    methods={["sheet"]}
    {preselect}
    onCreate={() => (newOpen = false)}
    onCreateRubric={(items) => void startRubric(items)}
    onParticipation={() => (newOpen = false)}
    onMore={() => (newOpen = false)}
    onImport={() => (newOpen = false)}
    onClose={() => {
      newOpen = false;
      preselect = "";
    }}
  />
{/if}
