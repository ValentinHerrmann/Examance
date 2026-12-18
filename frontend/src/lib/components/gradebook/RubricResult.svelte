<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** A student's result on one grade of a criterion sheet (issue #387): the computed total and grade, or the grade typed over it; an AI agent's suggestion with its reason and Confirm. */
  import { t } from "#lib/i18n";
  import { Button, Field, TextInput } from "#lib/components/ui";
  import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";
  import { entryValue, formatAverage, formatEntry, formatGrade, itemScale, parseGradeInput } from "#lib/gradebook/scales";
  import AgentBadge from "#lib/components/grading/AgentBadge.svelte";

  interface Props {
    item: GradeItemRecord;
    studentId: string;
    scheme: GradingScheme;
    writer: MarkWriter;
    onSaved: (undo: Undo | null) => void;
  }

  let { item, studentId, scheme, writer, onSaved }: Props = $props();

  let error = $state("");
  let entry = $derived(writer.entryOf(item.id, studentId));

  /** A whole grade reads like the table's cells, a converted fraction like an average. */
  function courseText(v: number): string {
    if (!Number.isInteger(v)) return formatAverage(v);
    return scheme.scale === "grades" ? formatGrade(v) : String(v);
  }
  let points = $derived(item.rubric?.content.mode === "points");

  function result(e: GradeEntryRecord | undefined): string {
    if (!e || e.value === undefined) return $t("gradebook.rubric.noResult");
    const course = entryValue(e, item, scheme);
    const grade = course === null ? "" : courseText(course);
    if (points) return `${$t("gradebook.rubric.total", { points: formatEntry(e, item, scheme).split("/")[0], max: item.maxPoints ?? "?" })} → ${grade}`;
    return grade;
  }

  let agentHint = $derived(
    entry?.agent ? [entry.agent.confirmedAt ? $t("grading.agent.confirmed") : $t("gradebook.rubric.aiHint"), $t("grading.agent.note", { note: entry.agent.note })].join(" · ") : ""
  );

  async function confirm() {
    error = "";
    try {
      onSaved(await writer.confirmAgent(item, studentId));
    } catch (err) {
      error = errorText(err);
    }
  }

  async function setOverride(text: string) {
    error = "";
    if (!text.trim()) {
      onSaved(await writer.mark(item, studentId, {}));
      return;
    }
    const mark = parseGradeInput(text, itemScale(item, scheme), scheme, item.maxPoints);
    if (!mark) {
      error = $t("gradebook.rubric.invalid");
      return;
    }
    onSaved(await writer.mark(item, studentId, mark));
  }
</script>

<div class="mt-3 flex flex-wrap items-end gap-3 border-t border-line pt-3">
  <div class="min-w-0 flex-1">
    <div class="text-sm text-muted">{$t("gradebook.rubric.result")}{#if entry?.override} · {$t("gradebook.rubric.overridden")}{/if}</div>
    <div class="text-lg font-semibold tabular-nums">{result(entry)}</div>
    {#if entry?.agent}
      <div class="mt-1 flex min-w-0 flex-wrap items-center gap-2">
        <AgentBadge confirmed={!!entry.agent.confirmedAt} title={agentHint} onConfirm={() => void confirm()} />
        <span class="min-w-0 text-sm text-muted">{entry.agent.note}</span>
      </div>
    {/if}
  </div>
  <Field label={points ? $t("gradebook.rubric.overridePointsLabel") : $t("gradebook.rubric.overrideLabel")} info={$t("gradebook.rubric.overrideHint")} error={error || undefined} compact class="w-44">
    {#snippet children({ id })}
      {#key `${item.id}|${studentId}|${entry?.value}|${entry?.override}`}
        <TextInput {id} size="sm" value={entry?.override ? formatEntry(entry, item, scheme).split("/")[0] : ""} onchange={(e: Event) => void setOverride((e.currentTarget as HTMLInputElement).value)} />
      {/key}
    {/snippet}
  </Field>
  {#if entry?.override}<Button size="sm" variant="text" onClick={() => void setOverride("")}>{$t("gradebook.rubric.clearOverride")}</Button>{/if}
</div>
