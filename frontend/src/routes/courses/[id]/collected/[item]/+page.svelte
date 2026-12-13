<script lang="ts">
  /** One collected grade (Sammelnote, issue #443, docs/dev/collected_grades.md): its parts and every student's points and absences on the Scores tab, rules, lesson times and key on the Settings tab. Built like a criterion sheet's use page; the result is an ordinary gradebook grade. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { faGear, faTableCells } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, FloatingNotice, PageHeader, PageShell, SaveStatus, Spinner, Tabs } from "#lib/components/ui";
  import { isActive } from "#lib/courses/courseRoster";
  import type { CollectedConfig, GradeEntryRecord, GradeItemRecord } from "#lib/db/schema";
  import { loadGradebook, type GradebookData } from "#lib/gradebook/gradebookData";
  import { courseStartYear } from "#lib/gradebook/schemes";
  import { MarkWriter, type Undo } from "#lib/gradebook/markWriter.svelte";
  import { lateJoiners } from "#lib/gradebook/collected";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { collectedHref, courseGradesHref, type CollectedTab } from "#lib/utils/links";
  import { compareText } from "#lib/utils/listSort";
  import ScoresTab from "#lib/components/collected/ScoresTab.svelte";
  import CollectedSettings from "#lib/components/collected/CollectedSettings.svelte";

  const TABS: readonly CollectedTab[] = ["scores", "settings"];
  const ICONS = { scores: faTableCells, settings: faGear } as const;

  let courseId = $derived(page.params.id ?? "");
  let itemId = $derived(page.params.item ?? "");
  let data = $state.raw<GradebookData | null>(null);
  let loadError = $state("");
  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  const guard = createLoadGuard();
  const key = () => get(sessionStore).sessionKey;
  // The scheme is read when a write runs, so the order of these declarations does not matter.
  const writer = new MarkWriter(key, entriesChanged, () => scheme ?? null, (sid) => joined.get(sid));

  let course = $derived(data?.course);
  let scheme = $derived(course?.gradingScheme);
  let readonly = $derived(!!course?.archivedAt);
  let item = $derived(data?.items.find((i) => i.id === itemId && i.collected));
  /** Late joiners' first day: collected parts before it do not count for them. */
  let joined = $derived(lateJoiners((data?.members ?? []).map((m) => m.enrolment)));
  let members = $derived(
    (data?.members ?? [])
      .filter((m) => isActive(m.enrolment))
      .sort((a, b) => (a.enrolment.classPosition ?? 1e9) - (b.enrolment.classPosition ?? 1e9) || compareText(a.student.studentName ?? "", b.student.studentName ?? ""))
  );
  let tab = $derived.by<CollectedTab>(() => {
    const asked = page.url.searchParams.get("tab") as CollectedTab | null;
    return asked && TABS.includes(asked) ? asked : "scores";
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
      // A part whose date has come since the last write now counts.
      if (item && !readonly) void recompute(item);
    } catch (err) {
      if (!isStale()) loadError = err instanceof Error ? err.message : String(err);
    }
  }

  function entriesChanged(_item: GradeItemRecord, entries: GradeEntryRecord[]) {
    if (data) data = { ...data, entries };
  }

  function itemSaved(next: GradeItemRecord) {
    if (data) data = { ...data, items: data.items.map((i) => (i.id === next.id ? next : i)), stored: new Set([...data.stored, next.id]) };
  }

  /** Offers Undo for a write; a null undo means it failed and the queue's status says why. */
  function saved(undo: Undo | null, message: string) {
    if (!undo) {
      notice?.show({ message: writer.status.error || $t("gradebook.cell.saveFailed"), timeoutMs: 6000 });
      return;
    }
    notice?.show({ message, action: { label: $t("gradebook.entry.undo"), onClick: () => void undo() }, timeoutMs: 6000, progress: true });
  }

  /** Parts, lesson times or rules changed: the item is stored, every result follows, and Undo puts the old settings back. */
  async function saveConfig(config: CollectedConfig, message: string, undoable = true): Promise<boolean> {
    const before = item;
    if (!before) return false;
    const next: GradeItemRecord = { ...before, collected: config };
    try {
      await gradeItemRepository.save(next, key());
      itemSaved(next);
      if (!(await recompute(next))) throw new Error(writer.status.error || $t("gradebook.cell.saveFailed"));
    } catch (err) {
      notice?.show({ message: err instanceof Error ? err.message : String(err), timeoutMs: 6000 });
      return false;
    }
    if (undoable && before.collected) {
      const old = before.collected;
      saved(async () => {
        await saveConfig(old, message, false);
      }, message);
    }
    return true;
  }

  /** The item form saved (a changed key changes every result). */
  function settingsSaved(next: GradeItemRecord, entries: GradeEntryRecord[]) {
    itemSaved(next);
    if (!data) return;
    data = { ...data, entries };
    writer.reset(entries, data.stored);
    void recompute(next);
  }

  /** Every active member's result after a change; true when all writes went through. */
  const recompute = async (next: GradeItemRecord) => !!(await writer.collectedRecompute(next, members.map((m) => m.student.id)));

  function setTab(next: string) {
    void goto(collectedHref(courseId, itemId, { tab: next as CollectedTab }), { replace: true });
  }

  $effect.pre(() => {
    const id = courseId;
    if (id) untrack(() => load(id));
  });
</script>

<svelte:head>
  <title>{item?.title || $t("collected.title")} — Examance</title>
</svelte:head>

<PageShell width="fluid">
  {#if loadError}
    <Alert severity="danger" title={$t("gradebook.loadFailed")}>
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={() => load(courseId)}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if !data || !course}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else if !scheme || !item?.collected}
    <Alert severity="warning" title={$t("collected.missing")}>
      <a href={courseGradesHref(courseId)} class="text-accent">{$t("collected.back")}</a>
    </Alert>
  {:else}
    <PageHeader level="h1" title={item.title || $t("collected.title")} context={course.title} back={{ href: courseGradesHref(courseId), label: $t("collected.back") }} helpTopic="collected">
      {#snippet actions()}<SaveStatus status={writer.status} />{/snippet}
    </PageHeader>
    {#if readonly}<Alert severity="info" class="mb-4">{$t("courses.detail.archivedNote")}</Alert>{/if}
    <Tabs class="mb-4" compact value={tab} label={item.title} onChange={setTab} items={TABS.map((id) => ({ id, label: $t(`collected.tabs.${id}`), icon: ICONS[id] }))} />

    <div class="@container flex min-h-0 flex-1 flex-col">
      {#if tab === "scores"}
        <ScoresTab {item} {scheme} {members} {writer} {readonly} onConfig={saveConfig} onSaved={saved} />
      {:else}
        <CollectedSettings courseTitle={course.title} {scheme} startYear={courseStartYear(course)} {item} {members} entries={writer.entries} keyOf={key} {readonly} onSaved={settingsSaved} onConfig={saveConfig} onDeleted={() => void goto(courseGradesHref(courseId))} />
      {/if}
    </div>
  {/if}
</PageShell>

<FloatingNotice bind:this={notice} placement="bottom" />
