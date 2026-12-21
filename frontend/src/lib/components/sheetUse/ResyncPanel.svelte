<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Taking over library changes into a sheet use one by one (issue #437): every change has a checkbox, and grading that would stop counting is listed loudly and needs a confirmation. */
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox } from "#lib/components/ui";
  import type { CriterionSheet } from "#lib/api/criterionSheets";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { CourseScale, GradeEntryRecord, GradeItemRecord } from "#lib/db/schema";
  import { defaultSelection, mergeRubric, resyncImpact, type RubricChange } from "#lib/gradebook/rubricDiff";
  import { rowsOf } from "#lib/gradebook/rubrics";

  interface Props {
    items: readonly GradeItemRecord[];
    entries: readonly GradeEntryRecord[];
    members: readonly CourseMember[];
    library: CriterionSheet;
    changes: readonly RubricChange[];
    /** The course scale results are whole grades on; unknown while loading. */
    scale: CourseScale | undefined;
    onApply: (sheet: CriterionSheet, dormant: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>) => Promise<void>;
    onClose: () => void;
  }

  let { items, entries, members, library, changes, scale, onApply, onClose }: Props = $props();

  let selected = $state.raw<ReadonlySet<string>>(new Set());
  let acknowledged = $state(false);
  let busy = $state(false);
  let error = $state("");
  let seeded = "";

  let snapshot = $derived(items[0]?.rubric);
  let modeSwitch = $derived(changes.some((c) => c.kind === "mode") && selected.has("mode:"));
  let merged = $derived(snapshot ? mergeRubric(snapshot.content, library.content, selected) : null);
  let impact = $derived(merged ? resyncImpact(items, entries, merged, scale) : null);
  let groups = $derived.by(() => {
    const titleOf = (gradeId: string) => library.content.grades.find((g) => g.id === gradeId)?.title ?? snapshot?.content.grades.find((g) => g.id === gradeId)?.title ?? "";
    const out: { id: string; title: string; changes: RubricChange[] }[] = [{ id: "", title: $t("gradebook.resync.sheetWide"), changes: [] }];
    for (const change of changes) {
      const id = change.gradeId ?? "";
      let group = out.find((g) => g.id === id);
      if (!group) {
        group = { id, title: titleOf(id), changes: [] };
        out.push(group);
      }
      group.changes.push(change);
    }
    return out.filter((g) => g.changes.length);
  });

  const nameOf = (studentId: string) => members.find((m) => m.student.id === studentId)?.student.studentName ?? "?";
  const columnOf = (itemId: string) => items.find((i) => i.id === itemId)?.title ?? "";
  function rowTitles(itemId: string, rowIds: readonly string[]): string {
    const r = items.find((i) => i.id === itemId)?.rubric;
    const rows = r ? rowsOf(r.content.grades.find((g) => g.id === r.gradeId)) : [];
    return rowIds.map((id) => rows.find((row) => row.id === id)?.title ?? "?").join(", ");
  }

  function detail(change: RubricChange): string {
    if (change.kind === "rowWeight") return `${change.from} → ${change.to}`;
    if (change.fields?.length) return change.fields.map((f) => $t(`gradebook.resync.fields.${f}`)).join(", ");
    return "";
  }

  function toggle(key: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    selected = next;
    acknowledged = false;
  }

  async function apply() {
    if (!merged || !impact) return;
    busy = true;
    error = "";
    try {
      await onApply({ ...library, content: merged }, impact.dormant);
      onClose();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  $effect.pre(() => {
    const key = changes.map((c) => c.key).join("|");
    if (key === seeded) return;
    seeded = key;
    selected = defaultSelection(changes);
    acknowledged = false;
  });
</script>

<section class="flex flex-col gap-3 rounded-xl border border-line p-3" aria-labelledby="resync-title">
  <div class="flex flex-wrap items-center gap-2">
    <h3 id="resync-title" class="m-0 me-auto text-base font-semibold">{$t("gradebook.resync.title")}</h3>
    <Button size="sm" variant="text" onClick={() => { selected = new Set(changes.map((c) => c.key)); acknowledged = false; }}>{$t("gradebook.resync.all")}</Button>
    <Button size="sm" variant="text" onClick={() => { selected = new Set(); acknowledged = false; }}>{$t("gradebook.resync.none")}</Button>
  </div>
  <p class="m-0 text-sm text-muted">{$t("gradebook.resync.intro")}</p>

  {#each groups as group (group.id)}
    <fieldset class="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
      <legend class="mb-1 text-sm font-semibold">{group.title}</legend>
      {#each group.changes as change (change.key)}
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <Checkbox
            checked={selected.has(change.key) || (modeSwitch && change.kind !== "mode")}
            disabled={busy || (modeSwitch && change.kind !== "mode")}
            onChange={(on) => toggle(change.key, on)}
            label={$t(`gradebook.resync.kinds.${change.kind}`, { title: change.title })}
          />
          {#if detail(change)}<span class="text-xs text-muted">{detail(change)}</span>{/if}
          {#if change.adjusted}<span class="text-xs text-warning-fg">{$t("gradebook.resync.adjusted")}</span>{/if}
        </div>
      {/each}
    </fieldset>
  {/each}

  {#if impact?.lost.length}
    <Alert severity="danger" title={$t("gradebook.resync.lostTitle", { count: impact.lost.length })}>
      <p class="m-0">{$t("gradebook.resync.lostText")}</p>
      <ul class="m-0 mt-2 max-h-48 overflow-y-auto ps-5 text-sm">
        {#each impact.lost as loss (`${loss.itemId}:${loss.studentId}:${loss.reason}`)}
          <li>
            <span class="font-semibold">{nameOf(loss.studentId)}</span>{items.length > 1 ? ` · ${columnOf(loss.itemId)}` : ""}:
            {$t(`gradebook.resync.reasons.${loss.reason}`)}{loss.rowIds.length ? ` (${rowTitles(loss.itemId, loss.rowIds)})` : ""}
          </li>
        {/each}
      </ul>
      <Checkbox class="mt-2" bind:checked={acknowledged} disabled={busy} label={$t("gradebook.resync.acknowledge")} />
    </Alert>
  {/if}
  {#if impact?.changed.length}<Alert severity="info">{$t("gradebook.resync.changed", { count: impact.changed.length })}</Alert>{/if}
  {#if error}<Alert severity="danger">{error}</Alert>{/if}

  <div class="flex flex-wrap justify-end gap-2">
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button
      severity={impact?.lost.length ? "danger" : "primary"}
      loading={busy}
      disabled={selected.size === 0 || (!!impact?.lost.length && !acknowledged)}
      onClick={() => void apply()}
    >
      {impact?.lost.length ? $t("gradebook.resync.applyAnyway") : $t("gradebook.resync.apply")}
    </Button>
  </div>
</section>
