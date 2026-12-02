<script lang="ts">
  import { untrack } from "svelte";
  import { Alert, Badge, Button, EmptyState, Field, Panel, SelectionToolbar, TableScroller, Textarea, TextInput } from "#lib/components/ui";
  import { Selection } from "#lib/utils/selection.svelte";
  import { createStudentWithSubmission } from "#lib/grading/scoreService";
  import { parseRosterLines } from "#lib/utils/rosterLines";
  import { buildSubmissionMap } from "#lib/utils/studentLookup";
  import { artemisIdOf, formatStudentName, mebisIdOf } from "#lib/utils/studentQr";
  import { duplicateCandidates, moveStudent, numberStudents, savePositions } from "#lib/students/classList";
  import { SYNC_FIELD_LABELS, type SyncField } from "#lib/courses/examOverrides";
  import OverrideReset from "#lib/components/courses/OverrideReset.svelte";
  import { faArrowDown, faArrowUp, faCodeMerge, faPen, faPlus, faTrash } from "@fortawesome/free-solid-svg-icons";
  import { get } from "svelte/store";
  import Checkbox from "#lib/components/ui/Checkbox.svelte";
  import StudentEditDialog from "#lib/components/students/StudentEditDialog.svelte";
  import StudentDeleteDialog from "#lib/components/students/StudentDeleteDialog.svelte";
  import StudentMergeDialog from "#lib/components/students/StudentMergeDialog.svelte";
  import StudentOrderMenu from "#lib/components/students/StudentOrderMenu.svelte";
  import { sessionStore } from "#lib/stores/session";
  import type { ExamRecord, StudentRecord, SubmissionRecord } from "#lib/db/schema";
  import { findVersion, hasSeveralVersions } from "#lib/exam/versions";
  import { t } from "#lib/i18n";
  import { extensionLabel } from "#lib/students/timeExtension";

  interface Props {
    examId: string;
    students?: StudentRecord[];
    submissions?: SubmissionRecord[];
    onRosterChanged?: () => void;
    /** The Students page's class list: no manual-grading add panel (students come from the course), the Mebis/Artemis ID column, and unscanned students shown as such. */
    listMode?: boolean;
    /** With several versions (issues #339, #348) the list shows and edits each student's planned version. */
    exam?: ExamRecord | null;
    /** The list's "add student" button, beside the order menu (list mode): single students for exceptions; whole classes come from the course. */
    onAdd?: () => void;
    /** Takes the course value of exam-only fields again (list mode, the ↺ beside a changed value). */
    onResetOverride?: (row: StudentRecord, fields: SyncField[]) => void;
  }

  let { examId, students = [], submissions = [], onRosterChanged = () => {}, listMode = false, exam = null, onAdd, onResetOverride }: Props = $props();
  let showVersions = $derived(listMode && !!exam && hasSeveralVersions(exam));

  let newName = $state("");
  let newStudentNumber = $state("");
  let newFallbackCode = $state("");
  let showBulk = $state(false);
  let bulkText = $state("");


  let submissionMap = $state.raw(new Map<string, SubmissionRecord>());
  // Only the newest build may write, so a slower stale build cannot overwrite a newer map.
  let submissionMapSeq = 0;

  async function handleAddSingle() {
    if (!newName.trim()) return;
    await createStudentWithSubmission(examId, {
      studentName: newName.trim(),
      studentNumber: newStudentNumber.trim() || undefined,
      fallbackCode: newFallbackCode.trim() || undefined,
    });

    newName = "";
    newStudentNumber = "";
    newFallbackCode = "";
    onRosterChanged();
  }

  async function handleAddBulk() {
    if (!bulkText.trim()) return;
    for (const parts of parseRosterLines(bulkText)) {
      const studentName = parts[0];
      if (!studentName) continue;
      await createStudentWithSubmission(examId, {
        studentName,
        studentNumber: parts[1] || undefined,
        fallbackCode: undefined,
      });
    }

    bulkText = "";
    showBulk = false;
    onRosterChanged();
  }


  // Deleting, bulk edits and merges each open a dialog that says what they affect (issue #209).
  let deleting = $state.raw<StudentRecord[] | null>(null);
  let editing = $state.raw<StudentRecord[] | null>(null);
  let merging = $state.raw<[StudentRecord, StudentRecord] | null>(null);
  const selection = new Selection();

  const submissionOf = (st: StudentRecord) => submissionMap.get(st.pseudonymHmac);
  const hasSubmission = (st: StudentRecord) => submissionMap.has(st.pseudonymHmac);
  let chosen = $derived(students.filter((st) => selection.has(st.pseudonymHmac)));
  let duplicates = $derived(listMode ? duplicateCandidates(students, hasSubmission) : []);
  const duplicateOf = (st: StudentRecord) => duplicates.find((pair) => pair.includes(st));

  // The class list's numbers (issue #266); the Students page passes the rows already in this order.
  let positions = $derived(listMode ? new Map(numberStudents(students).map((n) => [n.student.pseudonymHmac, n.position])) : null);
  let moving = $state(false);
  let moveError = $state("");

  async function move(st: StudentRecord, direction: "up" | "down") {
    moving = true;
    moveError = "";
    try {
      await savePositions(moveStudent(students, st.pseudonymHmac, direction), get(sessionStore).sessionKey, students);
      onRosterChanged();
    } catch (err) {
      moveError = `${$t("lms.students.order.failed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      moving = false;
    }
  }

  function finished() {
    deleting = editing = merging = null;
    selection.clear();
    onRosterChanged();
  }

  const bulkPlaceholder = "Musterfrau, Karin\t12345\nMustermann, Peter\t67890\n ...";

  $effect.pre(() => {
    const subs = submissions;
    const sts = students;
    const seq = ++submissionMapSeq;
    untrack(() =>
      buildSubmissionMap(subs, sts).then((m) => {
        if (seq === submissionMapSeq) submissionMap = m;
      }),
    );
  });
</script>

<div class="flex min-w-0 flex-col gap-6">
  {#if !listMode}
  <Panel title={$t("grading.manual.roster.addTitle")}>
    <form onsubmit={(e) => { e.preventDefault(); handleAddSingle(); }} class="flex flex-wrap items-end gap-4">
      <Field label={$t("grading.manual.roster.nameLabel")} class="min-w-[min(11rem,100%)] flex-1">
        {#snippet children({ id })}
          <TextInput
            {id}
            bind:value={newName}
            placeholder={$t("grading.manual.roster.namePlaceholder")}
            required
          />
        {/snippet}
      </Field>
      <Field label={$t("grading.manual.roster.numberLabel")} class="min-w-[min(11rem,100%)] flex-1">
        {#snippet children({ id })}
          <TextInput {id} bind:value={newStudentNumber} placeholder="123456" />
        {/snippet}
      </Field>
      <Field label={$t("grading.manual.roster.fallbackLabel")} class="min-w-[min(11rem,100%)] flex-1">
        {#snippet children({ id })}
          <TextInput {id} bind:value={newFallbackCode} placeholder="ABC1" />
        {/snippet}
      </Field>
      <Button type="submit" icon={faPlus}>{$t("grading.manual.roster.addButton")}</Button>
    </form>

    <Button
      variant="text"
      size="sm"
      class="mt-3"
      onClick={() => (showBulk = !showBulk)}
    >
      {showBulk ? $t("grading.manual.roster.hideBulk") : $t("grading.manual.roster.showBulk")}
    </Button>

    {#if showBulk}
      <div class="mt-3 flex flex-col gap-2">
        <p class="m-0 text-sm text-muted">
          {$t("grading.manual.roster.bulkHintPrefix")} <code>Name [Tab or Comma] StudentNumber</code>{$t("grading.manual.roster.bulkHintSuffix")}
        </p>
        <Textarea
          bind:value={bulkText}
          class="h-32 resize-y font-mono"
          placeholder={bulkPlaceholder}
        />
        <div class="flex justify-end gap-2">
          <Button variant="outlined" severity="secondary" onClick={() => (showBulk = false)}>{$t("common.cancel")}</Button>
          <Button onClick={handleAddBulk}>{$t("grading.manual.roster.bulkImport")}</Button>
        </div>
      </div>
    {/if}
  </Panel>
  {/if}

  {#if duplicates.length}
    <Panel title={$t("lms.students.duplicates.title", { count: duplicates.length })}>
      <p class="m-0 mb-3 text-sm text-muted">{$t("lms.students.duplicates.intro")}</p>
      <ul class="m-0 flex list-none flex-col gap-2 p-0">
        {#each duplicates as pair (pair[0].pseudonymHmac + pair[1].pseudonymHmac)}
          <li class="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <strong>{formatStudentName(pair[0].studentName)}</strong>
              <span class="text-muted">({pair.map((st) => (hasSubmission(st) ? $t("grading.manual.roster.scanned") : st.fromList ? $t("lms.students.fromList") : $t("lms.students.sticker"))).join(" + ")})</span>
            </span>
            <Button size="sm" variant="outlined" icon={faCodeMerge} onClick={() => (merging = pair)}>{$t("lms.students.merge.action")}</Button>
          </li>
        {/each}
      </ul>
    </Panel>
  {/if}

  <!-- One card for the list: selection, order and add in its head row, then the table. -->
  <Panel title={listMode ? $t("lms.students.listTitle", { count: students.length }) : undefined}>
    <div class="flex min-w-0 flex-col gap-3">
        <SelectionToolbar
          bare={listMode}
          count={chosen.length}
          total={students.length}
          onSelectAll={(on) => (on ? selection.set(students.map((st) => st.pseudonymHmac)) : selection.clear())}
          selectAllLabel={$t("lms.students.selection", { count: 0 })}
          countText={$t("lms.students.selection", { count: chosen.length })}
          reason={chosen.length !== 2 ? $t("lms.students.merge.needTwo") : ""}
        >
          {#snippet actions()}
            <Button size="sm" variant="outlined" icon={faPen} disabled={!chosen.length} onClick={() => (editing = chosen)}>{$t("lms.students.edit.action")}</Button>
            <Button size="sm" variant="outlined" icon={faCodeMerge} disabled={chosen.length !== 2} onClick={() => (merging = [chosen[0], chosen[1]])}>{$t("lms.students.merge.action")}</Button>
            <Button size="sm" variant="outlined" severity="danger" icon={faTrash} disabled={!chosen.length} onClick={() => (deleting = chosen)}>{$t("common.delete")}</Button>
          {/snippet}
          {#snippet end()}
            {#if listMode}
              <StudentOrderMenu {students} onDone={onRosterChanged} />
              {#if onAdd}<Button size="sm" icon={faPlus} onClick={onAdd}>{$t("lms.students.add.action")}</Button>{/if}
            {/if}
          {/snippet}
        </SelectionToolbar>
      {#if moveError}<Alert severity="danger">{moveError}</Alert>{/if}
      {#if students.length === 0}
        <EmptyState title={$t("grading.manual.roster.emptyState")} />
      {:else}
            <TableScroller>
              <table class="data-table data-table-compact data-table-sticky data-table-hover">
                <thead>
                  <tr>
                    <th class="w-8">
                      <Checkbox
                        checked={chosen.length > 0 && chosen.length === students.length}
                        onChange={(on) => (on ? selection.set(students.map((st) => st.pseudonymHmac)) : selection.clear())}
                        aria-label={$t("lms.students.selectAll")}
                      />
                    </th>
                    <th>{$t("grading.manual.roster.colNum")}</th>
                    <th>{$t(listMode ? "lms.students.colName" : "grading.manual.roster.colName")}</th>
                    <th class="w-px whitespace-normal">{$t(listMode ? "lms.students.colNumberShort" : "grading.manual.roster.colNumber")}</th>
                    {#if listMode}<th class="w-px whitespace-normal">{$t("lms.students.colMebisId")}</th><th class="w-px whitespace-normal">{$t("lms.students.colArtemisId")}</th>{/if}
                    <th>{$t("grading.manual.roster.colEmail")}</th>
                    {#if listMode}<th class="w-px whitespace-normal">{$t("lms.students.colNeeds")}</th>{/if}
                    {#if showVersions}<th class="w-px whitespace-normal">{$t("versions.column")}</th>{/if}
                    <th class="w-px whitespace-normal">{$t(listMode ? "lms.students.colPseudonym" : "grading.manual.roster.colPseudonym")}</th>
                    <th class="w-px whitespace-normal">{$t(listMode ? "lms.students.colScan" : "grading.manual.roster.colType")}</th>
                    <th class="w-px"><span class="sr-only">{$t("grading.manual.roster.colActions")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {#each students as st, i (st.pseudonymHmac)}
                    {@const sub = submissionMap.get(st.pseudonymHmac)}
                    {@const isScanned = !!(sub?.scanCt || sub?.scanIv || sub?.hasScan)}
                    <tr>
                      <td><Checkbox checked={selection.has(st.pseudonymHmac)} onChange={(on) => selection.toggle(st.pseudonymHmac, on)} aria-label={st.studentName || st.fallbackCode || ""} /></td>
                      <td class="whitespace-nowrap tabular-nums">{positions?.get(st.pseudonymHmac) ?? i + 1}{#if onResetOverride}<OverrideReset row={st} fields={["classPosition"]} onReset={onResetOverride} />{/if}</td>
                      <td>
                        <strong class="whitespace-nowrap">{st.studentName || $t("grading.manual.roster.unnamed")}</strong>{#if onResetOverride}<OverrideReset row={st} fields={["studentName"]} onReset={onResetOverride} />{/if}
                        {#if listMode && st.rosterStudentId && st.examOverrides?.length}
                          <Badge class="ml-1" severity="info" size="xs" title={$t("courses.examOnlyTip", { fields: st.examOverrides.map((f) => $t(SYNC_FIELD_LABELS[f as keyof typeof SYNC_FIELD_LABELS] ?? "courses.sync.fieldLink")).join(" · ") })}>{$t("courses.examOnly")}</Badge>
                        {/if}
                      </td>
                      <td class="whitespace-nowrap tabular-nums">{st.studentNumber || "-"}{#if onResetOverride}<OverrideReset row={st} fields={["studentNumber"]} onReset={onResetOverride} />{/if}</td>
                      {#if listMode}
                        <td class="whitespace-nowrap tabular-nums">{mebisIdOf(st) ?? "-"}{#if onResetOverride}<OverrideReset row={st} fields={["mebisId"]} onReset={onResetOverride} />{/if}</td>
                        <td class="whitespace-nowrap tabular-nums">{artemisIdOf(st) ?? "-"}{#if onResetOverride}<OverrideReset row={st} fields={["artemisId"]} onReset={onResetOverride} />{/if}</td>
                      {/if}
                      <td class="whitespace-nowrap">{st.email || "-"}{#if onResetOverride}<OverrideReset row={st} fields={["email"]} onReset={onResetOverride} />{/if}</td>
                      {#if listMode}<td class="whitespace-nowrap tabular-nums">{st.timeExtension ? extensionLabel(st.timeExtension) : "-"}{#if st.largePrint}<Badge class="ml-1" severity="secondary" size="xs">A3</Badge>{/if}{#if onResetOverride}<OverrideReset row={st} fields={["timeExtension", "largePrint"]} onReset={onResetOverride} />{/if}</td>{/if}
                      {#if showVersions && exam}
                        <td class="whitespace-nowrap">{#if st.versionId && exam.versions?.some((v) => v.id === st.versionId)}<Badge severity="info" size="xs">{findVersion(exam, st.versionId).label}</Badge>{:else}<span class="text-muted" title={$t("versions.unassigned")}>–<span class="sr-only">{$t("versions.unassigned")}</span></span>{/if}</td>
                      {/if}
                      <td>
                        <span class="block {listMode ? 'max-w-[10ch]' : 'max-w-[16ch]'} truncate font-mono text-sm text-muted" title={st.fallbackCode || st.pseudonymHmac.slice(0, 8)}>
                          {st.fallbackCode || st.pseudonymHmac.slice(0, 8)}
                        </span>
                      </td>
                      <td>
                        {#if isScanned}
                          <Badge severity="info" size="xs">{$t(listMode ? "lms.students.scanned" : "grading.manual.roster.scanned")}</Badge>
                        {:else if listMode && !sub}
                          <Badge severity="secondary" size="xs">{$t("lms.students.notScanned")}</Badge>
                        {:else}
                          <Badge severity="success" size="xs">{$t("grading.manual.roster.manual")}</Badge>
                        {/if}
                      </td>
                      <td class="whitespace-nowrap">
                        <div class="flex gap-0.5">
                          {#if listMode}
                            <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowUp} disabled={moving || i === 0} ariaLabel={$t("lms.students.order.moveUp")} title={$t("lms.students.order.moveUp")} onClick={() => move(st, "up")} />
                            <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowDown} disabled={moving || i === students.length - 1} ariaLabel={$t("lms.students.order.moveDown")} title={$t("lms.students.order.moveDown")} onClick={() => move(st, "down")} />
                          {/if}
                          <!-- The same dialog as the bulk edit, so one row gets the same fields and warnings. -->
                          <Button size="sm" variant="text" severity="secondary" iconOnly icon={faPen} ariaLabel={$t("common.edit")} title={$t("common.edit")} onClick={() => (editing = [st])} />
                          <Button size="sm" variant="text" severity="danger" iconOnly icon={faTrash} ariaLabel={$t("common.delete")} title={$t("common.delete")} onClick={() => (deleting = [st])} />
                        </div>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </TableScroller>
      {/if}
    </div>
  </Panel>
</div>

{#if deleting}
  {@const single = deleting.length === 1 ? duplicateOf(deleting[0]) : undefined}
  <StudentDeleteDialog
    {examId}
    students={deleting}
    {submissionOf}
    onMergeInstead={single ? () => ((merging = single), (deleting = null)) : undefined}
    onDone={finished}
    onCancel={() => (deleting = null)}
  />
{/if}
{#if editing}
  <StudentEditDialog students={editing} all={students} {hasSubmission} {exam} onSaved={finished} onClose={() => (editing = null)} />
{/if}
{#if merging}
  <StudentMergeDialog {examId} pair={merging} {hasSubmission} onDone={finished} onClose={() => (merging = null)} />
{/if}
