<script lang="ts">
  /** Points for a collected grade from an Artemis or Mebis export, a pasted list or the Artemis API (issue #443): each column fills a new or existing part, shown in a preview before anything is written, undone as a whole. */
  import { failureText } from "#lib/utils/errorText";
  import { faCheck, faFileArrowUp, faPaste } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, Select, Switch, TabPanel, Tabs, TextInput, actionIcons } from "#lib/components/ui";
  import ClassListFile from "#lib/components/lms/ClassListFile.svelte";
  import ImportRowMatches from "#lib/components/gradebook/ImportRowMatches.svelte";
  import type { ArtemisCourse, ArtemisQuiz, ArtemisScore } from "#lib/api/integrations";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { CollectedConfig, CollectedPart, GradeItemRecord } from "#lib/db/schema";
  import { artemisTable, columnMax, partOfQuiz, planPoints, pointsToWrite, quizDate, type PlannedPoints } from "#lib/gradebook/collectedImport";
  import { matchRows, parseGradeTable, type GradeTable } from "#lib/gradebook/gradeImport";
  import type { MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";
  import { formatNumber } from "#lib/utils/format";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import ArtemisQuizPicker from "./ArtemisQuizPicker.svelte";

  interface Props {
    item: GradeItemRecord;
    members: readonly CourseMember[];
    writer: MarkWriter;
    onConfig: (config: CollectedConfig, message: string) => Promise<boolean>;
    onSaved: (undo: Undo | null, message: string) => void;
  }

  let { item, members, writer, onConfig, onSaved }: Props = $props();
  const panelId = $props.id();

  type Source = "file" | "paste" | "artemis";
  const NEW = "";
  const SKIP = "skip";

  let isOpen = $state(false);
  let sourceTab = $state<Source>("file");
  let table = $state.raw<GradeTable | null>(null);
  let source = $state("");
  let readError = $state("");
  let picks = $state.raw<ReadonlyMap<number, string | null>>(new Map());
  /** Per column: `''` new part, `skip`, or an existing part's id; then the new part's fields. */
  let targets = $state<string[]>([]);
  let titles = $state<string[]>([]);
  let dates = $state<string[]>([]);
  let maxes = $state<string[]>([]);
  /** A new part's id per column, minted once so a retry never adds it twice. */
  let ids: string[] = [];
  let links: (CollectedPart["artemis"] | undefined)[] = [];
  let overwrite = $state(false);
  let saving = $state(false);
  let error = $state("");

  let config = $derived(item.collected!);

  export function open() {
    table = null;
    readError = "";
    error = "";
    isOpen = true;
  }

  function received(text: string, from: string) {
    const parsed = parseGradeTable(text, { symbols: [], maxNumber: 1000 });
    if (!parsed.columns.length || !parsed.rows.length) {
      readError = $t("gradebook.import.noGrades");
      return;
    }
    const byTitle = (title: string) => config.parts.find((p) => p.title.trim().toLowerCase() === title.trim().toLowerCase());
    start(parsed, from, parsed.columns.map((c) => byTitle(c)?.id ?? NEW), parsed.columns.map(() => ""), parsed.columns.map(() => undefined));
  }

  function fromArtemis(course: ArtemisCourse, quizzes: ArtemisQuiz[], scores: ArtemisScore[][]) {
    const links = quizzes.map((q) => ({ host: course.host, courseId: course.courseId, exerciseId: q.id }));
    start(artemisTable(quizzes, scores), "Artemis", quizzes.map((q) => partOfQuiz(config.parts, course.host, course.courseId, q.id)?.id ?? NEW), quizzes.map(quizDate), links);
  }

  function start(parsed: GradeTable, from: string, target: string[], date: string[], artemis: (CollectedPart["artemis"] | undefined)[]) {
    readError = "";
    source = from;
    picks = new Map();
    overwrite = false;
    targets = target;
    titles = [...parsed.columns];
    dates = date;
    maxes = parsed.columns.map((_, i) => {
      const max = columnMax(parsed, i);
      return max === undefined ? "" : formatNumber(max, { useGrouping: false });
    });
    ids = parsed.columns.map(() => crypto.randomUUID());
    links = artemis;
    table = parsed;
  }

  const partAt = (i: number) => config.parts.find((p) => p.id === targets[i]);
  const maxAt = (i: number) => partAt(i)?.maxPoints ?? parseDecimal(maxes[i]) ?? 0;
  const nameOf = (id: string) => members.find((m) => m.student.id === id)?.student.studentName ?? "?";

  let auto = $derived(table ? matchRows(table.rows, members) : []);
  let matches = $derived(table ? matchRows(table.rows, members, picks) : []);
  let plans = $derived(table ? table.columns.map((_, i) => (targets[i] === SKIP ? [] : planPoints(table!, i, matches, partAt(i)?.id, maxAt(i), writer.entries, item.id))) : []);
  let columns = $derived(plans.map((cells, i) => ({ partId: partAt(i)?.id ?? ids[i], cells })));
  let changes = $derived(pointsToWrite(columns, overwrite));
  let total = $derived([...changes.values()].reduce((n, c) => n + Object.keys(c.points ?? {}).length, 0));
  let fresh = $derived(table ? table.columns.map((_, i) => targets[i] === NEW && plans[i].some((c) => c.points !== undefined)) : []);
  let incomplete = $derived(fresh.some((on, i) => on && (!dates[i] || !titles[i]?.trim() || !(parseDecimal(maxes[i]) ?? 0))));
  let conflicts = $derived(plans.flatMap((cells, i) => cells.filter((c) => c.status === "conflict").map((c) => ({ c, i }))));
  let invalid = $derived(plans.flatMap((cells) => cells.filter((c) => c.status === "invalid")));

  const count = (cells: PlannedPoints[], status: PlannedPoints["status"]) => cells.filter((c) => c.status === status).length;

  async function apply() {
    saving = true;
    error = "";
    try {
      const added: CollectedPart[] = fresh.flatMap((on, i) => (on && !config.parts.some((p) => p.id === ids[i]) ? [{ id: ids[i], title: titles[i].trim(), date: dates[i], maxPoints: parseDecimal(maxes[i]) ?? 0, artemis: links[i] }] : []));
      const next = added.length ? { ...config, parts: [...config.parts, ...added] } : config;
      if (added.length && !(await onConfig(next, $t("collected.importScores.title")))) return;
      const undo = await writer.collected({ ...item, collected: next }, changes);
      if (!undo) throw new Error(writer.status.error);
      isOpen = false;
      onSaved(undo, $t("collected.importScores.saved", { count: total }));
    } catch (err) {
      error = failureText($t("gradebook.import.failed"), err);
    } finally {
      saving = false;
    }
  }
</script>

{#if isOpen}
  <Modal open title={$t("collected.importScores.title")} size="large" onClose={() => !saving && (isOpen = false)} {error}>
    {#if !table}
      <div class="flex flex-col gap-4">
        <Tabs compact value={sourceTab} label={$t("collected.importScores.title")} {panelId} onChange={(id) => (sourceTab = id as Source)} items={[
          { id: "file", label: $t("collected.importScores.sources.file"), icon: faFileArrowUp },
          { id: "paste", label: $t("collected.importScores.sources.paste"), icon: faPaste },
          { id: "artemis", label: $t("collected.importScores.sources.artemis"), icon: actionIcons.download },
        ]} />
        <TabPanel id={panelId} value={sourceTab}>
          {#if sourceTab === "file"}
            <ClassListFile onText={received} texts={{ fileHint: $t("collected.importScores.fileHint") }} />
          {:else if sourceTab === "paste"}
            <ClassListFile mode="paste" onText={received} texts={{ pasteLabel: $t("collected.importScores.pasteLabel"), pasteHint: $t("collected.importScores.pasteHint") }} />
          {:else}
            <ArtemisQuizPicker onLoaded={fromArtemis} />
          {/if}
        </TabPanel>
        {#if readError}<p class="m-0 text-sm text-danger-fg" role="alert">{readError}</p>{/if}
      </div>
    {:else}
      <div class="flex flex-col gap-4">
        <p class="m-0 text-sm text-muted">{source}</p>
        {#each table.columns as column, i (i)}
          <section class="flex flex-col gap-2 rounded-md border border-line p-3">
            <p class="m-0 font-semibold">{column || $t("gradebook.import.column", { n: i + 1 })}</p>
            <Field compact label={$t("collected.importScores.target")}>
              {#snippet children({ id })}
                <Select {id} size="sm" bind:value={targets[i]}>
                  <option value={NEW}>{$t("collected.importScores.newPart")}</option>
                  {#each config.parts as part (part.id)}<option value={part.id}>{part.title}</option>{/each}
                  <option value={SKIP}>{$t("collected.importScores.skipColumn")}</option>
                </Select>
              {/snippet}
            </Field>
            {#if targets[i] === NEW}
              <div class="grid grid-cols-1 gap-2 @md:grid-cols-3">
                <Field compact label={$t("collected.part.title")}>
                  {#snippet children({ id })}<TextInput {id} size="sm" bind:value={titles[i]} invalid={fresh[i] && !titles[i]?.trim()} />{/snippet}
                </Field>
                <Field compact label={$t("collected.importScores.partDate")} required>
                  {#snippet children({ id })}<TextInput {id} size="sm" type="date" bind:value={dates[i]} invalid={fresh[i] && !dates[i]} />{/snippet}
                </Field>
                <Field compact label={$t("collected.importScores.partMax")} required>
                  {#snippet children({ id })}<TextInput {id} size="sm" inputmode="decimal" bind:value={maxes[i]} invalid={fresh[i] && !(parseDecimal(maxes[i]) ?? 0)} />{/snippet}
                </Field>
              </div>
            {/if}
            {#if targets[i] !== SKIP}
              <p class="m-0 text-sm">{$t("collected.importScores.counts", { new: count(plans[i], "new"), conflict: count(plans[i], "conflict"), same: count(plans[i], "same"), invalid: count(plans[i], "invalid") })}</p>
            {/if}
          </section>
        {/each}
        {#if incomplete}<p class="m-0 text-sm text-warning-fg">{$t("collected.importScores.needDate")}</p>{/if}

        <ImportRowMatches {members} {matches} {auto} {picks} onPick={(line, sid) => (picks = new Map([...picks, [line, sid]]))} />

        {#if conflicts.length}
          <section class="flex flex-col gap-2">
            <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.conflictsTitle")}</h3>
            <ul class="m-0 max-h-40 list-none overflow-auto p-0 text-sm">
              {#each conflicts as { c, i } (`${i}|${c.studentId}`)}<li>{nameOf(c.studentId)}: {c.current} → {c.points}</li>{/each}
            </ul>
            <Switch bind:checked={overwrite} label={$t("gradebook.import.overwrite")} />
          </section>
        {/if}

        {#if invalid.length}
          <section class="flex flex-col gap-2">
            <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.invalidTitle")}</h3>
            <ul class="m-0 max-h-40 list-none overflow-auto p-0 text-sm text-danger-fg">
              {#each invalid as c, k (k)}<li>{$t("gradebook.import.invalidCell", { name: nameOf(c.studentId), text: c.raw })}</li>{/each}
            </ul>
          </section>
        {/if}

        <div class="flex flex-wrap justify-end gap-2">
          <Button variant="text" severity="secondary" disabled={saving} onClick={() => (table = null)}>{$t("gradebook.import.back")}</Button>
          <Button icon={faCheck} loading={saving} disabled={saving || total === 0 || incomplete} onClick={apply}>{$t("collected.importScores.apply", { count: total })}</Button>
        </div>
      </div>
    {/if}
  </Modal>
{/if}
