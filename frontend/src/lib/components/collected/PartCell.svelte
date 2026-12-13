<script lang="ts">
  /** One student's points on one part of a collected grade (issue #443): the score field, its status tint and the absence menu. */
  import { faCheck, faEllipsisVertical, faUserSlash } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Menu, MenuItem } from "#lib/components/ui";
  import PartMarks from "./PartMarks.svelte";
  import ScoreInputCell from "#lib/components/manual-grading/ScoreInputCell.svelte";
  import type { CollectedLessons, CollectedPart } from "#lib/db/schema";
  import { previousLessonOf, type PartResult } from "#lib/gradebook/collected";
  import type { CollectedChange } from "#lib/gradebook/markWriter.svelte";

  interface Props {
    part: CollectedPart;
    lessons: readonly CollectedLessons[];
    studentName: string;
    result: PartResult | undefined;
    readonly: boolean;
    value?: string;
    onCommit: () => void;
    onMark: (change: CollectedChange) => void;
  }

  let { part, lessons, studentName, result, readonly, value = $bindable(), onCommit, onMark }: Props = $props();

  // No result: the part lies ahead (or has no maximum) and does not count yet, so nothing is flagged.
  let status = $derived(result?.status ?? "present");
  let before = $derived(previousLessonOf(part, lessons));
  let absent = $derived(status === "absentQuizDay" || status === "absentBefore");
  let dropped = $derived(!!result && result.maxCounted === 0 && result.pointsCounted === 0 && status !== "missing");
  let tint = $derived([absent && "bg-info/10", status === "missing" && "bg-warning/15", dropped && "opacity-60"].filter(Boolean).join(" "));
  let hint = $derived(
    [absent ? $t(`collected.scores.legend.${status as "absentQuizDay" | "absentBefore"}`) : "", status === "missing" ? $t("collected.scores.legend.missing") : "", dropped ? $t("collected.scores.legend.notCounted") : "", result?.bonus ? $t("collected.scores.legend.bonus") : ""]
      .filter(Boolean)
      .join(" · ")
  );

  /** One absence state per part: the quiz day, the lesson before, or neither. */
  function mark(next: "absentQuizDay" | "absentBefore" | "present") {
    const dates = [part.date, before].filter((d): d is string => !!d);
    if (next === "present") onMark({ removeAbsences: dates });
    else if (next === "absentQuizDay") onMark({ addAbsences: [part.date] });
    else if (before) onMark({ addAbsences: [before], removeAbsences: [part.date] });
  }
</script>

{#if readonly}
  <td class="whitespace-nowrap {tint}">
    <span class="font-semibold">{value || "-"}</span> <span class="text-sm text-muted">/ {part.maxPoints}</span>
    <PartMarks {absent} missing={status === "missing"} bonus={!!result?.bonus} {hint} />
  </td>
{:else}
  <ScoreInputCell bind:value max={part.maxPoints} {onCommit} class={tint} label={$t("collected.scores.cellLabel", { part: part.title, student: studentName })}>
    <PartMarks {absent} missing={status === "missing"} bonus={!!result?.bonus} {hint} />
    <Menu
      label={$t("collected.scores.marks", { part: part.title, student: studentName })}
      icon={faEllipsisVertical}
      showLabel={false}
      chevron={false}
      triggerClass="inline-flex size-8 items-center justify-center rounded-md align-middle text-muted hover:bg-surface-inset pointer-coarse:size-11"
    >
      <MenuItem icon={faUserSlash} checked={status === "absentQuizDay"} onSelect={() => mark("absentQuizDay")}>{$t("collected.scores.absentQuizDay")}</MenuItem>
      <MenuItem icon={faUserSlash} checked={status === "absentBefore"} disabled={!before} onSelect={() => mark("absentBefore")}>{$t("collected.scores.absentBefore")}</MenuItem>
      <MenuItem icon={faCheck} checked={!absent} onSelect={() => mark("present")}>{$t("collected.scores.present")}</MenuItem>
    </Menu>
  </ScoreInputCell>
{/if}
