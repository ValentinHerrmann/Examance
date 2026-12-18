<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Everything a presentation or project prints or exports, in one menu (issue #387): the sheet of the one graded now, all sheets, a blank sheet, the plan, and the Artemis team file. */
  import { faCalendarDays, faFile, faFileExport, faFileLines, faPrint, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { moduleOn } from "#lib/modules/modules";
  import { t } from "#lib/i18n";
  import { get } from "svelte/store";
  import { fmt } from "#lib/utils/format";
  import { sessionStore } from "#lib/stores/session";
  import { Menu, MenuItem } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { MarkWriter } from "#lib/gradebook/markWriter.svelte";
  import { downloadRubricPdf, downloadSchedulePdf, filledSheets, sheetStudents } from "#lib/gradebook/rubricPrint";
  import { scheduleOrder, type PlanRow } from "#lib/gradebook/sheetPlan";
  import ArtemisExport from "#lib/components/gradebook/ArtemisExport.svelte";
  import type { GradeTarget } from "./GradeTab.svelte";

  interface Props {
    title: string;
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    rows: readonly PlanRow[];
    writer: MarkWriter;
    /** The one graded now; absent off the grading tab. */
    target: GradeTarget | null;
  }

  let { title, scheme, items, members, rows, writer, target }: Props = $props();

  let exporter: ReturnType<typeof ArtemisExport> | undefined = $state();
  let error = $state("");
  let sheet = $derived(items[0]?.rubric);
  let ordered = $derived(scheduleOrder(rows).filter((r) => r.studentIds.length));
  const nameOf = (sid: string) => members.find((m) => m.student.id === sid)?.student.studentName ?? "";
  let teamStudents = $derived(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "", login: m.student.artemisLogin })));

  /** The students in plan order with their slot's date and topic. */
  const students = (ids: readonly string[]) => sheetStudents(ids, members, rows);

  async function run(work: () => Promise<void>) {
    error = "";
    try {
      await work();
    } catch (err) {
      error = errorText(err);
    }
  }

  const printFor = (ids: readonly string[], name: string) => run(() => downloadRubricPdf(filledSheets(items, students(ids), (i, s) => writer.entryOf(i, s), scheme), name, { targetId: items[0]?.courseId ?? "", key: get(sessionStore).sessionKey }));
  const printBlank = () => run(async () => {
    if (sheet) await downloadRubricPdf([{ title: sheet.sheetName, content: sheet.content, gradeIds: items.map((i) => i.rubric?.gradeId ?? "") }], sheet.sheetName);
  });
  const printPlan = () =>
    run(() => {
      const days = new Map<string, { name: string; members: string; topic: string }[]>();
      // The plan as the editor shows it: still undated first.
      for (const row of scheduleOrder(rows, { undatedFirst: true }).filter((r) => r.studentIds.length)) {
        const day = row.slot.date ? $fmt.date(row.slot.date) : $t("gradebook.plan.undated");
        const list = days.get(day) ?? [];
        list.push({ name: row.team?.name ?? nameOf(row.studentIds[0]), members: row.team ? row.studentIds.map(nameOf).join(", ") : "", topic: row.slot.topic ?? "" });
        days.set(day, list);
      }
      return downloadSchedulePdf(title, [...days].map(([heading, list]) => ({ heading, rows: list })));
    });
</script>

<Menu label={$t("gradebook.sheetUse.outputs")} icon={faPrint} align="end">
  {#snippet children({ close })}
    <MenuItem icon={faFile} disabled={!target} onSelect={() => { close(); if (target) void printFor(target.studentIds, `${title} ${target.label}`); }}>
      {target ? $t("gradebook.sheetUse.printCurrent", { name: target.label }) : $t("gradebook.sheetUse.printCurrentNone")}
    </MenuItem>
    <MenuItem icon={faUsers} onSelect={() => { close(); void printFor(ordered.flatMap((r) => r.studentIds), title); }}>{$t("gradebook.sheetUse.printAll")}</MenuItem>
    <MenuItem icon={faFileLines} onSelect={() => { close(); void printBlank(); }}>{$t("gradebook.sheetUse.printBlank")}</MenuItem>
    {#if $moduleOn("sheet_planning")}
      <MenuItem icon={faCalendarDays} onSelect={() => { close(); void printPlan(); }}>{$t("gradebook.sheetUse.printPlan")}</MenuItem>
    {/if}
    <MenuItem icon={faFileExport} disabled={!items[0]?.teams?.length} onSelect={() => { close(); exporter?.run(); }}>{$t("gradebook.teams.artemis.export")}</MenuItem>
  {/snippet}
</Menu>
{#if error}<span class="text-sm text-danger-fg" role="alert">{error}</span>{/if}
<ArtemisExport bind:this={exporter} teams={items[0]?.teams ?? []} students={teamStudents} name={title} courseId={items[0]?.courseId} />
