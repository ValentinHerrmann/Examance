<script lang="ts">
  /** The results of a presentation or project (issue #387): every student under their slot (group or alone, with date and topic), each grade of the sheet with its course grade, typed results and members who differ from their group marked. A click opens grading there. */
  import { faPen, faRobot, faUserPen } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Icon, TableScroller } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeTeam, GradingScheme } from "#lib/db/schema";
  import type { MarkWriter } from "#lib/gradebook/markWriter.svelte";
  import { gradeOf, teamValues } from "#lib/gradebook/rubrics";
  import { entryValue, formatAverage, formatEntry, itemScale } from "#lib/gradebook/scales";
  import { scheduleOrder, type PlanRow } from "#lib/gradebook/sheetPlan";
  import { isUnconfirmedAgentEntry } from "#lib/gradebook/agentGrades";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    rows: readonly PlanRow[];
    writer: MarkWriter;
    onOpen: (studentId: string) => void;
  }

  let { scheme, items, members, rows, writer, onOpen }: Props = $props();

  let ordered = $derived(scheduleOrder(rows).filter((r) => r.studentIds.length));
  const nameOf = (sid: string) => members.find((m) => m.student.id === sid)?.student.studentName ?? "";
  const gradeTitle = (item: GradeItemRecord) => (item.rubric ? (gradeOf(item.rubric.content, item.rubric.gradeId)?.title ?? item.title) : item.title);

  /** A member's own value on a row the group also has, differing from it. */
  function differs(item: GradeItemRecord, team: GradeTeam | undefined, sid: string): boolean {
    if (!team) return false;
    const own = writer.entryOf(item.id, sid)?.criteria ?? {};
    const group = teamValues(team, item.id, writer.entries);
    return Object.entries(group).some(([rowId, cell]) => {
      const mine = own[rowId];
      return !!mine && !mine.fromTeam && (mine.value !== cell.value || (mine.text ?? "") !== (cell.text ?? ""));
    });
  }

  function cell(item: GradeItemRecord, sid: string): { text: string; course?: string; override?: boolean; aiOpen?: boolean } {
    const entry = writer.entryOf(item.id, sid);
    if (!entry || entry.value === undefined) return { text: "–" };
    const course = entryValue(entry, item, scheme);
    const raw = itemScale(item, scheme) === "raw";
    return { text: formatEntry(entry, item, scheme), course: raw && course !== null ? formatAverage(course) : undefined, override: entry.override, aiOpen: isUnconfirmedAgentEntry(entry) };
  }
</script>

<TableScroller>
  <table class="data-table data-table-compact data-table-hover">
    <thead>
      <tr>
        <th class="text-start">{$t("gradebook.plan.name")}</th>
        {#each items as item (item.id)}<th class="text-center">{gradeTitle(item)}</th>{/each}
      </tr>
    </thead>
    <tbody>
      {#each ordered as row (row.slot.id)}
        <tr class="bg-surface-inset">
          <th colspan={items.length + 1} class="text-start text-sm font-semibold">
            {row.team?.name ?? $t("gradebook.plan.alone")}
            <span class="ms-2 font-normal text-muted">{row.slot.date ? $fmt.date(row.slot.date) : $t("gradebook.plan.undated")}{row.slot.topic ? ` · ${row.slot.topic}` : ""}</span>
          </th>
        </tr>
        {#each row.studentIds as sid (sid)}
          <tr>
            <td><button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-start text-accent" onclick={() => onOpen(sid)}>{nameOf(sid)}</button></td>
            {#each items as item (item.id)}
              {@const c = cell(item, sid)}
              <td class="text-center tabular-nums {c.aiOpen ? 'text-muted italic' : ''}">
                {c.text}{#if c.course}<span class="ms-1 text-muted">({c.course})</span>{/if}
                {#if c.override}<Icon icon={faPen} class="ms-1 text-muted" label={$t("gradebook.sheetUse.typed")} />{/if}
                {#if c.aiOpen}<Icon icon={faRobot} class="ms-1 text-warning-fg" label={$t("gradebook.rubric.aiOpen")} />{/if}
                {#if differs(item, row.team, sid)}<Icon icon={faUserPen} class="ms-1 text-warning-fg" label={$t("gradebook.sheetUse.differs")} />{/if}
              </td>
            {/each}
          </tr>
        {/each}
      {/each}
    </tbody>
  </table>
</TableScroller>
<p class="mt-2 mb-0 text-sm text-muted"><Icon icon={faUserPen} class="text-warning-fg" /> {$t("gradebook.sheetUse.differs")} · <Icon icon={faPen} /> {$t("gradebook.sheetUse.typed")} · <Icon icon={faRobot} class="text-warning-fg" /> {$t("gradebook.rubric.aiOpen")}</p>
