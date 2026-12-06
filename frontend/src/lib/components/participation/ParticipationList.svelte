<script lang="ts">
  /** The class as a stamp list (issue #389), after the `gradebook/GradeEntry` list: a tap on a row logs the current stamp, a long-press or the comment button opens the comment sheet, the log button the student's log. */
  import { faClockRotateLeft, faCommentDots, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Icon } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradingScheme } from "#lib/db/schema";
  import type { StudentStats } from "#lib/participation/notes";
  import { formatSuggestion } from "#lib/participation/suggestions";
  import { longPress } from "#lib/utils/longPress";

  interface Props {
    scheme: GradingScheme;
    members: readonly CourseMember[];
    statsOf: (studentId: string) => StudentStats;
    readonly: boolean;
    /** Room at the bottom while the Undo notice floats there. */
    padded?: boolean;
    onStamp: (studentId: string) => void;
    onComment: (studentId: string) => void;
    onLog: (studentId: string) => void;
  }

  let { scheme, members, statsOf, readonly, padded = false, onStamp, onComment, onLog }: Props = $props();

  /** "Anna Muster, entries: 3, suggestion 2.33". */
  function rowLabel(name: string, stats: StudentStats, shown: string): string {
    const parts = [name, $t("participation.count", { count: stats.count })];
    if (stats.suggestion?.belowMin) parts.push($t("participation.tooFew"));
    if (shown) parts.push($t("participation.suggestion", { value: shown }));
    if (stats.unreadable) parts.push($t("participation.unreadable", { count: stats.unreadable }));
    return parts.join(", ");
  }
</script>

<ul class="m-0 flex min-w-0 list-none flex-col divide-y divide-line p-0 {padded ? 'pb-24' : ''}">
  {#each members as m (m.student.id)}
    {@const id = m.student.id}
    {@const name = m.student.studentName ?? ""}
    {@const stats = statsOf(id)}
    {@const value = stats.suggestion?.value}
    {@const shown = value === null || value === undefined ? "" : formatSuggestion(value, scheme)}
    <li class="flex min-w-0 items-center gap-1 py-1">
      <button
        type="button"
        class="flex min-h-10 min-w-0 flex-1 cursor-pointer touch-manipulation items-center gap-3 rounded-md border-0 bg-transparent px-2 py-1.5 text-start text-content select-none [-webkit-touch-callout:none] hover:bg-surface-inset disabled:cursor-default disabled:hover:bg-transparent pointer-coarse:min-h-11"
        aria-label={rowLabel(name, stats, shown)}
        disabled={readonly}
        use:longPress={{ onLongPress: () => !readonly && onComment(id) }}
        onclick={() => onStamp(id)}
      >
        <span class="min-w-0 flex-1 truncate font-medium">{name}</span>
        {#if stats.unreadable}<Icon icon={faTriangleExclamation} class="text-warning-fg" />{/if}
        <Badge severity={stats.suggestion?.belowMin ? "warning" : "secondary"} size="xs" class="tabular-nums">{stats.count}</Badge>
        {#if stats.suggestion}<span class="w-12 shrink-0 text-end text-sm text-muted tabular-nums">{shown || "–"}</span>{/if}
      </button>
      {#if !readonly}
        <Button iconOnly variant="text" severity="secondary" icon={faCommentDots} ariaLabel={$t("participation.list.comment", { name })} title={$t("participation.list.comment", { name })} onClick={() => onComment(id)} />
      {/if}
      <Button iconOnly variant="text" severity="secondary" icon={faClockRotateLeft} ariaLabel={$t("participation.list.log", { name })} title={$t("participation.list.log", { name })} onClick={() => onLog(id)} />
    </li>
  {/each}
</ul>
