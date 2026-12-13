<script lang="ts">
  /** The Scores tab of a collected grade (issue #443): students down, parts across (a card per student on the phone), each cell a score field with its absence menu; the last column the percent and grade, tapped to type a grade over it. */
  import { faCircleExclamation, faLayerGroup, faPenToSquare, faStarHalfStroke, faUserSlash } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, EmptyState, ExpandableCard, Icon, TableScroller, actionIcons } from "#lib/components/ui";
  import GradeCellEditor from "#lib/components/gradebook/GradeCellEditor.svelte";
  import type { CollectedConfig, CollectedPart, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import { collectedResult, partCheck, type CollectedResult } from "#lib/gradebook/collected";
  import type { CollectedChange, MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";
  import { scoreToWrite } from "#lib/grading/scoreInput";
  import { today } from "#lib/courses/enrolment";
  import { formatNumber, formatPercent } from "#lib/utils/format";
  import PartCell from "./PartCell.svelte";
  import PartHeader from "./PartHeader.svelte";
  import ResultButton from "./ResultButton.svelte";
  import PartDialog from "./PartDialog.svelte";
  import ScoreImportDialog from "./ScoreImportDialog.svelte";
  import AbsenceImportDialog from "./AbsenceImportDialog.svelte";

  interface Props {
    item: GradeItemRecord;
    scheme: GradingScheme;
    members: readonly CourseMember[];
    writer: MarkWriter;
    readonly: boolean;
    onConfig: (config: CollectedConfig, message: string) => Promise<boolean>;
    onSaved: (undo: Undo | null, message: string) => void;
  }

  let { item, scheme, members, writer, readonly, onConfig, onSaved }: Props = $props();

  let config = $derived(item.collected!);
  let parts = $derived([...config.parts].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title)));
  let partDialog: ReturnType<typeof PartDialog> | undefined = $state();
  let scoreImport: ReturnType<typeof ScoreImportDialog> | undefined = $state();
  let absenceImport: ReturnType<typeof AbsenceImportDialog> | undefined = $state();
  let editor = $state.raw<{ studentId: string; anchor: { x: number; y: number } } | null>(null);
  let expanded = $state<string | null>(null);

  /** Typed text per `student|part`; `synced` is the stored text it was last filled from, so a refill never clobbers a field being typed in. */
  let drafts = $state<Record<string, string>>({});
  const synced: Record<string, string> = {};

  const cellKey = (sid: string, pid: string) => `${sid}|${pid}`;
  const storedText = (sid: string, pid: string) => {
    const points = writer.entryOf(item.id, sid)?.parts?.[pid]?.points;
    return points === undefined ? "" : formatNumber(points, { useGrouping: false });
  };

  const todayIso = today();
  let results = $derived(new Map<string, CollectedResult>(members.map((m) => [m.student.id, collectedResult(config, writer.entryOf(item.id, m.student.id), todayIso, writer.joinedOn(m.student.id))])));
  /** Cells to check per student: points despite missing the quiz day, none or 0 despite being there. */
  let checks = $derived(new Map([...results].map(([sid, r]) => [sid, r.parts.filter((p) => partCheck(p)).length])));
  let checkTotal = $derived([...checks.values()].reduce((a, b) => a + b, 0));
  let anyOverride = $derived(members.some((m) => writer.entryOf(item.id, m.student.id)?.override));

  function commit(member: CourseMember, part: CollectedPart) {
    const sid = member.student.id;
    const parsed = scoreToWrite(drafts[cellKey(sid, part.id)], part.maxPoints);
    if (!parsed) return;
    const current = writer.entryOf(item.id, sid)?.parts?.[part.id]?.points ?? null;
    if (parsed.write === current) return;
    void write(sid, { points: { [part.id]: parsed.write } }, $t("collected.scores.savedPoints", { student: member.student.studentName ?? "" }));
  }

  async function write(sid: string, change: CollectedChange, message: string) {
    onSaved(await writer.collected(item, new Map([[sid, change]])), message);
  }

  function nameOf(sid: string): string {
    return members.find((m) => m.student.id === sid)?.student.studentName ?? "";
  }

  function percentText(r: CollectedResult | undefined): string {
    return r?.percent == null ? "–" : formatPercent(r.percent / 100);
  }

  function openEditor(sid: string, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    editor = { studentId: sid, anchor: { x: r.left, y: r.bottom } };
  }

  function moveEditor(step: -1 | 1) {
    if (!editor) return;
    const at = members.findIndex((m) => m.student.id === editor?.studentId);
    const next = members[at + step];
    // The table and the phone cards both hold the button: take the one on screen.
    const el = next && [...document.querySelectorAll<HTMLElement>(`[data-result="${next.student.id}"]`)].find((x) => x.offsetParent !== null);
    editor = null;
    if (next && el) openEditor(next.student.id, el);
  }

  $effect.pre(() => {
    const keys = members.flatMap((m) => parts.map((p) => [m.student.id, p.id] as const));
    const stored = keys.map(([sid, pid]) => storedText(sid, pid));
    keys.forEach(([sid, pid], i) => {
      const k = cellKey(sid, pid);
      if (synced[k] === stored[i]) return;
      synced[k] = stored[i];
      drafts[k] = stored[i];
    });
  });
</script>

<div class="flex min-h-0 flex-1 flex-col gap-3">
  {#if !readonly}
    <div class="flex flex-wrap gap-2">
      <Button icon={actionIcons.add} onClick={() => partDialog?.open()}>{$t("collected.scores.addPart")}</Button>
      <Button variant="outlined" icon={actionIcons.import} onClick={() => scoreImport?.open()}>{$t("collected.scores.importScores")}</Button>
      <Button variant="outlined" icon={faUserSlash} disabled={!parts.length} onClick={() => absenceImport?.open()}>{$t("collected.scores.importAbsences")}</Button>
    </div>
  {/if}

  {#if checkTotal}
    <p class="m-0 flex items-center gap-2 text-sm text-danger-fg" role="status">
      <Icon icon={faCircleExclamation} />
      <span class="font-semibold">{$t("collected.scores.checkCount", { count: checkTotal })}</span>
      <span class="text-muted">{$t("collected.scores.checkCountHint")}</span>
    </p>
  {/if}

  {#if !parts.length}
    <EmptyState icon={faLayerGroup} title={$t("collected.scores.emptyTitle")} description={$t("collected.scores.emptyText")} />
  {:else}
    <div class="hidden min-h-0 flex-1 flex-col md:flex">
      <TableScroller fill label={item.title}>
        <table class="data-table data-table-compact data-table-sticky">
          <thead>
            <tr>
              <th scope="col" class="sticky start-0 z-2 bg-surface-raised">{$t("collected.scores.student")}</th>
              {#each parts as part (part.id)}<th scope="col"><PartHeader {part} {readonly} onEdit={(p) => partDialog?.open(p)} /></th>{/each}
              <th scope="col">{$t("collected.scores.result")}</th>
            </tr>
          </thead>
          <tbody>
            {#each members as member (member.student.id)}
              {@const sid = member.student.id}
              {@const r = results.get(sid)}
              <tr>
                <th scope="row" class="sticky start-0 z-[1] bg-surface-raised font-normal">{member.student.studentName}</th>
                {#each parts as part (part.id)}
                  <PartCell {part} lessons={config.lessons} studentName={member.student.studentName ?? ""} result={r?.parts.find((p) => p.partId === part.id)} {readonly} bind:value={drafts[cellKey(sid, part.id)]} onCommit={() => commit(member, part)} onMark={(c) => void write(sid, c, $t("collected.scores.savedAbsence", { student: member.student.studentName ?? "" }))} />
                {/each}
                <td class="whitespace-nowrap"><ResultButton {item} {scheme} studentId={sid} studentName={member.student.studentName ?? ""} entry={writer.entryOf(item.id, sid)} percent={percentText(r)} {readonly} onOpen={openEditor} /></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </TableScroller>
    </div>

    <div class="flex flex-col gap-2 md:hidden">
      {#each members as member (member.student.id)}
        {@const sid = member.student.id}
        {@const r = results.get(sid)}
        <ExpandableCard title={member.student.studentName ?? ""} expanded={expanded === sid} onToggle={() => (expanded = expanded === sid ? null : sid)}>
          {#snippet badges()}
            {#if checks.get(sid)}<Badge size="xs" severity="danger">{$t("collected.scores.checkCount", { count: checks.get(sid) ?? 0 })}</Badge>{/if}
            <Badge size="xs">{percentText(r)}</Badge>
          {/snippet}
          {#snippet body()}
            <table class="data-table">
              <tbody>
                {#each parts as part (part.id)}
                  <tr>
                    <th scope="row" class="font-normal"><PartHeader {part} {readonly} onEdit={(p) => partDialog?.open(p)} /></th>
                    <PartCell {part} lessons={config.lessons} studentName={member.student.studentName ?? ""} result={r?.parts.find((p) => p.partId === part.id)} {readonly} bind:value={drafts[cellKey(sid, part.id)]} onCommit={() => commit(member, part)} onMark={(c) => void write(sid, c, $t("collected.scores.savedAbsence", { student: member.student.studentName ?? "" }))} />
                  </tr>
                {/each}
              </tbody>
            </table>
            <div class="mt-2 flex items-center gap-2">
              <span class="text-sm text-muted">{$t("collected.scores.result")}</span>
              <ResultButton {item} {scheme} studentId={sid} studentName={member.student.studentName ?? ""} entry={writer.entryOf(item.id, sid)} percent={percentText(r)} {readonly} onOpen={openEditor} />
            </div>
          {/snippet}
        </ExpandableCard>
      {/each}
    </div>

    <p class="m-0 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
      <span><Icon icon={faUserSlash} class="text-info-fg" /> {$t("collected.scores.legend.absentQuizDay")} / {$t("collected.scores.legend.absentBefore")}</span>
      <span><Icon icon={faCircleExclamation} class="text-danger-fg" /> {$t("collected.scores.legend.check")}</span>
      <span class="opacity-60">{$t("collected.scores.legend.notCounted")}</span>
      <span><Icon icon={faStarHalfStroke} class="text-success-fg" /> {$t("collected.scores.legend.bonus")}</span>
      {#if anyOverride}<span><Icon icon={faPenToSquare} class="text-accent" /> {$t("collected.scores.legend.override")}</span>{/if}
    </p>
  {/if}
</div>

<PartDialog bind:this={partDialog} {config} {onConfig} />
<ScoreImportDialog bind:this={scoreImport} {item} {members} {writer} {onConfig} {onSaved} />
<AbsenceImportDialog bind:this={absenceImport} {item} {members} {writer} {onSaved} />

{#if editor}
  {@const e = editor}
  {#key e.studentId}
    <GradeCellEditor {scheme} {item} studentId={e.studentId} studentName={nameOf(e.studentId)} {writer} anchor={e.anchor} onSaved={(undo, message) => onSaved(undo, message)} onMove={moveEditor} onClose={() => (editor = null)} />
  {/key}
{/if}
