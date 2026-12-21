<script lang="ts">
  import { pastedScore } from "#lib/grading/scoreInput";
  import { studentsHref } from "#lib/utils/links";
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { sessionStore } from "#lib/stores/session";
  import { saveSubmissionScores, submissionForStudent } from "#lib/grading/scoreService";
  import { buildSubmissionMap } from "#lib/utils/studentLookup";
  import { detectColumns, duplicateRoles, matchPastedStudent, pastedCells, pastedValues, type DuplicateRole } from "#lib/grading/pasteImport";
  import { mcOwnedExerciseIds } from "#lib/grading/mcBoxOptions";
  import { scoreRepository } from "#lib/repositories/scoreRepository";
  import type {
    ExerciseRecord,
    ExerciseScoreRecord,
    StudentRecord,
    SubmissionRecord,
  } from "#lib/db/schema";
  import { t } from "#lib/i18n";
  import { faArrowLeft, faArrowRight, faCheck } from "@fortawesome/free-solid-svg-icons";
  import { Alert, Badge, Button, Checkbox, Field, Modal, Select, TableScroller, Textarea } from "#lib/components/ui";

  interface Props {
    examId: string;
    /** The pasted score columns: each exercise once, whichever versions link it. */
    exercises?: ExerciseRecord[];
    /** The exercises a submission is scored on (its exam version's); default: every column. */
    exercisesOf?: (sub: SubmissionRecord) => ExerciseRecord[];
    students?: StudentRecord[];
    submissions?: SubmissionRecord[];
    /** Per submission id, the exercises whose score the MC check owns: marked in the preview, never imported (#461). */
    mcOwned?: Map<string, Set<string>>;
    onClose?: () => void;
    onImportComplete?: () => void;
  }

  let {
    examId,
    exercises = [],
    exercisesOf,
    students = [],
    submissions = [],
    mcOwned = new Map(),
    onClose = () => {},
    onImportComplete = () => {},
  }: Props = $props();

  let step: 1 | 2 | 3 = $state(1);
  let rawTsv = $state("");

  // Column mapping: detected from the header row, changeable in the preview (issue #483).
  let nameColIdx = $state(0);
  let numberColIdx = $state(-1);
  let hasHeader = $state(false);
  let matrix: string[][] = $state.raw([]);

  interface ParsedRow {
    rawName: string;
    rawNumber?: string;
    matchedStudent?: StudentRecord;
    /** Several students share the name: never imported. */
    ambiguous: boolean;
    /** Another pasted row names the same student: the last such row wins, the earlier ones are not imported. */
    duplicate?: DuplicateRole;
    /** Null for an empty cell, NaN for text that is not a number (shown as invalid and never imported). */
    scores: (number | null)[];
    cells: string[];
  }

  /** A preview cell's style: invalid text in red, a value that is not imported struck through. */
  function cellClass(invalid: boolean, skipped: boolean): string {
    if (invalid) return "font-bold text-danger-fg";
    return skipped ? "text-muted line-through" : "";
  }

  /** A preview cell: "-" when empty, the pasted text when it is not a number, else the number. */
  function shownScore(score: number | null, cell: string): string {
    if (score === null) return "-";
    if (Number.isNaN(score)) return cell;
    return String(score);
  }

  let parsedRows: ParsedRow[] = $state.raw([]);
  let headerCells = $derived(matrix[0] ?? []);
  let columnOptions = $derived(headerCells.map((cell, i) => ({ value: String(i), label: hasHeader && cell ? cell : $t("grading.manual.paste.columnN", { n: i + 1 }) })));

  // Raw: the preview reads it; executeImport mutates it and the parent's `submissions` in place.
  let submissionMap = $state.raw(new Map<string, SubmissionRecord>());
  // Only the newest build may write, so a slower stale build cannot overwrite a newer map.
  let submissionMapSeq = 0;

  function parseTsvData() {
    if (!rawTsv.trim()) return;
    matrix = pastedCells(rawTsv);
    if (matrix.length === 0) return;
    ({ name: nameColIdx, number: numberColIdx, header: hasHeader } = detectColumns(matrix[0]));
    updateParsedRows();
    step = 2;
  }

  function updateParsedRows() {
    const k = exercises.length;
    const rows: ParsedRow[] = [];

    for (const cells of hasHeader ? matrix.slice(1) : matrix) {
      const rawName = (cells[nameColIdx] || "").trim();
      if (!rawName) continue;

      const rawNumber = numberColIdx >= 0 ? (cells[numberColIdx] || "").trim() : undefined;
      const match = matchPastedStudent(students, rawName, rawNumber);

      // Trailing K exercise columns
      const exerciseScores: (number | null)[] = [];
      const scoreCells: string[] = [];
      const totalCols = cells.length;

      for (let exIdx = 0; exIdx < k; exIdx++) {
        // Look at trailing K columns or matching indices
        const colIdx = totalCols >= k ? totalCols - k + exIdx : nameColIdx + 1 + exIdx;
        const cellVal = cells[colIdx] ?? "";
        scoreCells.push(cellVal.trim());

        exerciseScores.push(pastedScore(cellVal));
      }

      rows.push({
        rawName,
        rawNumber,
        matchedStudent: match.student,
        ambiguous: match.ambiguous,
        scores: exerciseScores,
        cells: scoreCells,
      });
    }

    const roles = duplicateRoles(rows.map((r) => r.matchedStudent));
    parsedRows = rows.map((r, i) => ({ ...r, duplicate: roles.get(i) }));
  }

  /** Whether a pasted cell holds a score the MC check owns for the row's student: shown, but never imported. */
  function mcLocked(row: ParsedRow, idx: number): boolean {
    const sub = row.matchedStudent ? submissionMap.get(row.matchedStudent.pseudonymHmac) : undefined;
    const ex = exercises[idx];
    return !!sub && !!ex && row.scores[idx] !== null && !!mcOwned.get(sub.id)?.has(ex.id);
  }

  let importedRows = $derived(parsedRows.filter((r) => r.matchedStudent && r.duplicate !== "superseded"));
  let mcSkipped = $derived(importedRows.reduce((n, row) => n + row.scores.filter((_, idx) => mcLocked(row, idx)).length, 0));

  let importing = $state(false);
  let importError = $state("");

  async function executeImport() {
    if (importing) return;
    importing = true;
    importError = "";
    try {
      await importRows();
    } catch (err) {
      // Rows written so far stay; a retry writes them again.
      importError = (err as Error)?.message || String(err);
      return;
    } finally {
      importing = false;
    }
    onImportComplete();
    onClose();
  }

  async function importRows() {
    const key = get(sessionStore).sessionKey;
    // One read for the whole exam instead of one per row; the rows carry OMR data a pasted score must not drop.
    const existingBySub = new Map<string, Map<string, ExerciseScoreRecord>>();
    for (const row of await scoreRepository.getByExamId(examId, key)) {
      const rows = existingBySub.get(row.submissionId) ?? new Map<string, ExerciseScoreRecord>();
      rows.set(row.exerciseId, row);
      existingBySub.set(row.submissionId, rows);
    }

    for (const row of parsedRows) {
      // Unknown names are skipped (students come from the Students page); of several rows for one student only the last counts.
      if (!row.matchedStudent || row.duplicate === "superseded") continue;
      let sub = submissionMap.get(row.matchedStudent.pseudonymHmac);
      if (!sub) {
        sub = await submissionForStudent(examId, row.matchedStudent);
        submissions.push(sub);
        submissionMap.set(row.matchedStudent.pseudonymHmac, sub);
      }

      // Blank or out-of-range cells, exercises outside the student's version and MC scores the MC check owns (checked on the fresh read) keep the stored score.
      const own = new Set((exercisesOf?.(sub) ?? exercises).map((ex) => ex.id));
      const existing = existingBySub.get(sub.id) ?? new Map<string, ExerciseScoreRecord>();
      const values = pastedValues(exercises, row.scores, own, mcOwnedExerciseIds(exercises, existing.values()));
      await saveSubmissionScores(examId, sub, [...own], values, { existing });
    }
  }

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

<Modal open={true} size="large" title={$t("grading.manual.paste.title")} error={importError} onClose={onClose}>
  <div class="mb-3 flex flex-wrap gap-2">
    <Badge severity={step === 1 ? "primary" : "secondary"}>{$t("grading.manual.paste.step1")}</Badge>
    <Badge severity={step === 2 ? "primary" : "secondary"}>{$t("grading.manual.paste.step2")}</Badge>
    <Badge severity={step === 3 ? "primary" : "secondary"}>{$t("grading.manual.paste.step3")}</Badge>
  </div>

  {#if step === 1}
    <div>
      <p class="mt-0 text-content">
        {$t("grading.manual.paste.pasteHint")}
      </p>
      <Textarea
        class="min-h-44 font-mono text-sm"
        bind:value={rawTsv}
        placeholder={$t("grading.manual.paste.textareaPlaceholder")}
      />
    </div>
  {:else if step === 2}
    <div>
      <div class="mb-3 flex flex-wrap items-end gap-3">
        <Field label={$t("grading.manual.paste.nameColumn")} class="min-w-[min(11rem,100%)] flex-1">
          {#snippet children({ id })}
            <Select {id} size="sm" value={String(nameColIdx)} onchange={(e) => { nameColIdx = Number(e.currentTarget.value); updateParsedRows(); }}>
              {#each columnOptions as opt (opt.value)}<option value={opt.value}>{opt.label}</option>{/each}
            </Select>
          {/snippet}
        </Field>
        <Field label={$t("grading.manual.paste.idColumn")} class="min-w-[min(11rem,100%)] flex-1">
          {#snippet children({ id })}
            <Select {id} size="sm" value={String(numberColIdx)} onchange={(e) => { numberColIdx = Number(e.currentTarget.value); updateParsedRows(); }}>
              <option value="-1">{$t("grading.manual.paste.noColumn")}</option>
              {#each columnOptions as opt (opt.value)}<option value={opt.value}>{opt.label}</option>{/each}
            </Select>
          {/snippet}
        </Field>
        <Checkbox bind:checked={hasHeader} onChange={updateParsedRows} label={$t("grading.manual.paste.firstRowHeader")} />
      </div>
      {#if parsedRows.some((r) => r.duplicate || r.ambiguous)}
        <Alert severity="warning" class="mb-3">{$t("grading.manual.paste.duplicatesWarning")}</Alert>
      {/if}
      {#if mcSkipped > 0}
        <Alert severity="info" class="mb-3">{$t("grading.manual.paste.mcSkipped", { count: mcSkipped })}</Alert>
      {/if}
      {#if parsedRows.some((r) => !r.matchedStudent)}
        <Alert severity="info" class="mb-3">
          {$t("grading.manual.paste.notOnStudentsPage", { count: parsedRows.filter((r) => !r.matchedStudent).length })}
          {#snippet actions()}
            <Button size="sm" variant="outlined" severity="secondary" href={studentsHref(examId)}>{$t("lms.students.manage")}</Button>
          {/snippet}
        </Alert>
      {/if}

      <TableScroller maxHeight="max-h-96" class="rounded-md border border-line">
        <table class="data-table data-table-compact data-table-sticky">
          <thead>
            <tr>
              <th>{$t("grading.manual.paste.colStatus")}</th>
              <th>{$t("grading.manual.paste.colName")}</th>
              <th>{$t("grading.manual.paste.colId")}</th>
              {#each exercises as ex, idx}
                <th>{ex.name} ({ex.maxPoints}p)</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each parsedRows as row}
              <tr>
                <td>
                  {#if row.ambiguous}
                    <Badge severity="danger" size="xs">{$t("grading.manual.paste.ambiguous")}</Badge>
                  {:else if row.duplicate === "superseded"}
                    <Badge severity="secondary" size="xs">{$t("grading.manual.paste.superseded")}</Badge>
                  {:else if row.duplicate}
                    <Badge severity="warning" size="xs">{$t("grading.manual.paste.duplicate")}</Badge>
                  {:else if row.matchedStudent}
                    <Badge severity="success" size="xs">{$t("grading.manual.paste.matched")}</Badge>
                  {:else}
                    <Badge severity="secondary" size="xs">{$t("grading.manual.paste.skipped")}</Badge>
                  {/if}
                </td>
                <td><strong>{row.rawName}</strong></td>
                <td>{row.rawNumber || "-"}</td>
                {#each row.scores as score, idx}
                  {@const maxP = exercises[idx]?.maxPoints || 0}
                  {@const isInvalid = score !== null && (Number.isNaN(score) || score < 0 || score > maxP)}
                  {@const locked = mcLocked(row, idx)}
                  <td class={cellClass(isInvalid, locked || row.duplicate === "superseded")} title={locked ? $t("grading.manual.paste.mcCellSkipped") : undefined}>
                    {shownScore(score, row.cells[idx])}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </TableScroller>
    </div>
  {:else if step === 3}
    <div class="py-6 text-center">
      <h3 class="mt-0 text-lg font-semibold text-content">{$t("grading.manual.paste.readyTitle")}</h3>
      <p class="text-content">
        {$t("grading.manual.paste.importingRecords", { count: importedRows.length })}
      </p>
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>

    <div class="ml-auto flex gap-2">
      {#if step === 1}
        <Button iconRight={faArrowRight} disabled={!rawTsv.trim()} onClick={parseTsvData}>
          {$t("grading.manual.paste.nextPreview")}
        </Button>
      {:else if step === 2}
        <Button variant="outlined" severity="secondary" icon={faArrowLeft} onClick={() => (step = 1)}>
          {$t("grading.manual.paste.back")}
        </Button>
        <Button iconRight={faArrowRight} onClick={() => (step = 3)}>
          {$t("grading.manual.paste.nextConfirm")}
        </Button>
      {:else if step === 3}
        <Button variant="outlined" severity="secondary" icon={faArrowLeft} onClick={() => (step = 2)}>
          {$t("grading.manual.paste.back")}
        </Button>
        <Button icon={faCheck} loading={importing} disabled={importing} onClick={executeImport}>
          {$t("grading.manual.paste.executeImport")}
        </Button>
      {/if}
    </div>
  {/snippet}
</Modal>
