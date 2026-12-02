<script lang="ts">
  /** A course's students (issue #374): the class-list table of the exam's Students page for persistent students, with leaving and history instead of scans. Selection actions are greyed out with their reason, never hidden. */
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { faArrowDown, faArrowUp, faClockRotateLeft, faPen, faRightFromBracket, faRightToBracket, faTrash, faUsers, faUserXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, SelectionToolbar, TableScroller } from "#lib/components/ui";
  import StudentEditDialog from "#lib/components/students/StudentEditDialog.svelte";
  import StudentOrderMenu from "#lib/components/students/StudentOrderMenu.svelte";
  import LeaveCourseDialog from "./LeaveCourseDialog.svelte";
  import StudentHistoryDialog from "./StudentHistoryDialog.svelte";
  import type { CourseRecord, EnrolmentRecord, StudentRecord } from "#lib/db/schema";
  import { asListRow, deleteStudents, isActive, removeFromCourse, saveListRows, setLeft, type CourseMember } from "#lib/courses/courseRoster";
  import { moveStudent, numberStudents } from "#lib/students/classList";
  import { extensionLabel } from "#lib/students/timeExtension";
  import { eraseRosterStudent } from "#lib/gdpr/rosterSubject";
  import { sessionStore } from "#lib/stores/session";
  import { Selection } from "#lib/utils/selection.svelte";
  import { fmt } from "#lib/utils/format";
  import { artemisIdOf, formatStudentName, mebisIdOf } from "#lib/utils/studentQr";

  interface Props {
    course: CourseRecord;
    members: readonly CourseMember[];
    courses: readonly CourseRecord[];
    enrolments: readonly EnrolmentRecord[];
    /** Archived courses are read-only. */
    readonly?: boolean;
    onChanged: () => void;
  }

  let { course, members, courses, enrolments, readonly = false, onChanged }: Props = $props();

  const noSubmission = () => false;
  let rows = $derived(members.map(asListRow));
  let numbered = $derived(numberStudents(rows));
  let memberOf = $derived(new Map(members.map((m) => [m.student.id, m])));
  const selection = new Selection();
  let chosen = $derived(members.filter((m) => selection.has(m.student.id)));
  let chosenActive = $derived(chosen.filter((m) => isActive(m.enrolment)));
  let chosenLeft = $derived(chosen.filter((m) => !isActive(m.enrolment)));

  let editing = $state.raw<CourseMember[] | null>(null);
  let leaving = $state.raw<CourseMember[] | null>(null);
  let history = $state.raw<CourseMember | null>(null);
  let confirm = $state.raw<{ kind: "remove" | "delete" | "erase"; members: CourseMember[] } | null>(null);
  let busy = $state(false);
  let error = $state("");

  const key = () => get(sessionStore).sessionKey;

  async function run(work: () => Promise<void>) {
    busy = true;
    error = "";
    try {
      await work();
      onChanged();
    } catch (err) {
      error = `${$t("courses.roster.failed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      busy = false;
    }
  }

  const saveRows = (changed: StudentRecord[]) => saveListRows(members, changed, key());
  const move = (m: CourseMember, direction: "up" | "down") => run(() => saveRows(moveStudent(rows, m.student.id, direction)));
  const rejoin = (list: CourseMember[]) => run(() => setLeft(list, null, undefined, key()));

  async function confirmed() {
    if (!confirm) return;
    const { kind, members: list } = confirm;
    await run(async () => {
      if (kind === "remove") await removeFromCourse(list);
      else if (kind === "delete") await deleteStudents(list.map((m) => m.student));
      else for (const m of list) await eraseRosterStudent(m.student.id); // NOSONAR: one student at a time, each audited
      selection.clear();
    });
    confirm = null;
  }

  const confirmText = { remove: "courses.roster.removeConfirm", delete: "courses.roster.deleteConfirm", erase: "courses.roster.eraseConfirm" } as const;
  const confirmMessage = { remove: "courses.roster.removeMessage", delete: "courses.roster.deleteMessage", erase: "courses.roster.eraseMessage" } as const;

  // Rows that left the list (deleted, removed) leave the selection too.
  $effect.pre(() => {
    const ids = members.map((m) => m.student.id);
    untrack(() => selection.prune(ids));
  });
</script>

<div class="flex min-w-0 flex-col gap-3">
  {#if error}<Alert severity="danger" onDismiss={() => (error = "")}>{error}</Alert>{/if}
  {#if members.length === 0}
    <EmptyState icon={faUsers} level="h2" title={$t("courses.roster.emptyTitle")} description={$t("courses.roster.emptyBody")} />
  {:else}
    {#if !readonly}
      <SelectionToolbar bare count={chosen.length} total={members.length} onSelectAll={(on) => (on ? selection.set(members.map((m) => m.student.id)) : selection.clear())} selectAllLabel={$t("lms.students.selection", { count: 0 })} countText={$t("lms.students.selection", { count: chosen.length })}>
        {#snippet actions()}
          <Button size="sm" variant="outlined" icon={faPen} disabled={!chosen.length || busy} onClick={() => (editing = chosen)}>{$t("lms.students.edit.action")}</Button>
          <Button size="sm" variant="outlined" icon={faRightFromBracket} disabled={!chosenActive.length || busy} title={chosenActive.length ? undefined : $t("courses.roster.noActive")} onClick={() => (leaving = chosenActive)}>{$t("courses.roster.leave")}</Button>
          <Button size="sm" variant="outlined" icon={faRightToBracket} disabled={!chosenLeft.length || busy} title={chosenLeft.length ? undefined : $t("courses.roster.noLeft")} onClick={() => rejoin(chosenLeft)}>{$t("courses.roster.rejoin")}</Button>
          <Button size="sm" variant="outlined" icon={faUserXmark} disabled={!chosen.length || busy} onClick={() => (confirm = { kind: "remove", members: chosen })}>{$t("courses.roster.remove")}</Button>
          <Button size="sm" variant="outlined" severity="danger" icon={faTrash} disabled={!chosen.length || busy} onClick={() => (confirm = { kind: "delete", members: chosen })}>{$t("common.delete")}</Button>
          <Button size="sm" variant="text" severity="danger" disabled={chosen.length !== 1 || busy} title={chosen.length === 1 ? undefined : $t("courses.roster.eraseOne")} onClick={() => (confirm = { kind: "erase", members: chosen })}>{$t("courses.roster.erase")}</Button>
        {/snippet}
        {#snippet end()}<StudentOrderMenu students={rows} save={saveRows} onDone={onChanged} />{/snippet}
      </SelectionToolbar>
    {/if}
    <TableScroller>
      <table class="data-table data-table-compact data-table-sticky data-table-hover">
        <thead>
          <tr>
            {#if !readonly}
              <th class="w-8"><Checkbox checked={chosen.length > 0 && chosen.length === members.length} onChange={(on) => (on ? selection.set(members.map((m) => m.student.id)) : selection.clear())} aria-label={$t("lms.students.selectAll")} /></th>
            {/if}
            <th>{$t("grading.manual.roster.colNum")}</th>
            <th>{$t("grading.manual.roster.colName")}</th>
            <th class="w-px whitespace-normal">{$t("lms.students.colMebisId")}</th>
            <th class="w-px whitespace-normal">{$t("lms.students.colArtemisId")}</th>
            <th>{$t("grading.manual.roster.colEmail")}</th>
            <th class="w-px whitespace-normal">{$t("lms.students.colNeeds")}</th>
            <th>{$t("courses.roster.colStatus")}</th>
            <th class="w-px"><span class="sr-only">{$t("grading.manual.roster.colActions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {#each numbered as { student: row, position }, i (row.pseudonymHmac)}
            {@const m = memberOf.get(row.pseudonymHmac)}
            {#if m}
              {@const active = isActive(m.enrolment)}
              <tr class={active ? "" : "text-muted"}>
                {#if !readonly}
                  <td><Checkbox checked={selection.has(m.student.id)} onChange={(on) => selection.toggle(m.student.id, on)} aria-label={row.studentName ?? ""} /></td>
                {/if}
                <td class="tabular-nums">{position}</td>
                <td><strong class="whitespace-nowrap">{formatStudentName(row.studentName) || $t("grading.manual.roster.unnamed")}</strong></td>
                <td class="tabular-nums">{mebisIdOf(row) ?? "-"}</td>
                <td class="tabular-nums">{artemisIdOf(row) ?? "-"}</td>
                <td class="whitespace-nowrap">{row.email || "-"}</td>
                <td class="whitespace-nowrap tabular-nums">{row.timeExtension ? extensionLabel(row.timeExtension) : "-"}{#if row.largePrint}<Badge class="ml-1" severity="secondary" size="xs">A3</Badge>{/if}</td>
                <td class="whitespace-nowrap">
                  {#if active}
                    <Badge severity="success" size="xs">{$t("courses.roster.active")}</Badge>
                  {:else}
                    <Badge severity="secondary" size="xs" title={m.enrolment.leftNote}>{$t("courses.roster.leftOn", { date: $fmt.date(m.enrolment.leftOn ?? "") })}</Badge>
                  {/if}
                </td>
                <td class="whitespace-nowrap">
                  <div class="flex gap-0.5">
                    {#if !readonly}
                      <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowUp} disabled={busy || i === 0} ariaLabel={$t("lms.students.order.moveUp")} title={$t("lms.students.order.moveUp")} onClick={() => move(m, "up")} />
                      <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowDown} disabled={busy || i === numbered.length - 1} ariaLabel={$t("lms.students.order.moveDown")} title={$t("lms.students.order.moveDown")} onClick={() => move(m, "down")} />
                      <Button size="sm" variant="text" severity="secondary" iconOnly icon={faPen} ariaLabel={$t("common.edit")} title={$t("common.edit")} onClick={() => (editing = [m])} />
                    {/if}
                    <Button size="sm" variant="text" severity="secondary" iconOnly icon={faClockRotateLeft} ariaLabel={$t("courses.roster.history")} title={$t("courses.roster.history")} onClick={() => (history = m)} />
                  </div>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </TableScroller>
  {/if}
</div>

{#if editing}
  <StudentEditDialog students={editing.map(asListRow)} all={rows} hasSubmission={noSubmission} save={saveRows} onSaved={() => ((editing = null), onChanged())} onClose={() => (editing = null)} />
{/if}
{#if leaving}
  <LeaveCourseDialog members={leaving} onSaved={() => ((leaving = null), selection.clear(), onChanged())} onClose={() => (leaving = null)} />
{/if}
{#if history}
  <StudentHistoryDialog student={history.student} {courses} {enrolments} onClose={() => (history = null)} />
{/if}
<ConfirmDialog
  open={confirm !== null}
  title={confirm ? $t(confirmText[confirm.kind], { count: confirm.members.length }) : ""}
  message={confirm ? $t(confirmMessage[confirm.kind], { count: confirm.members.length, course: course.title }) : ""}
  confirmText={confirm ? $t(confirmText[confirm.kind], { count: confirm.members.length }) : ""}
  cancelText={$t("common.cancel")}
  severity={confirm?.kind === "remove" ? "primary" : "danger"}
  {busy}
  onConfirm={confirmed}
  onCancel={() => (confirm = null)}
/>
