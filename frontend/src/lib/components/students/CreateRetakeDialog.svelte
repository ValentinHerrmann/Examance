<script lang="ts">
  /** "Create retake", the one way to make a retake (issues #339, #348, #405): the next retake version, filled from the first version with other variants of equal points, for the chosen students (preselected: those without a paper); everyone else without a planned version stays on the base version. Opened through `open()` from the Content, Students and Print steps. */
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, Field, Modal, Spinner, TableScroller, TextInput, actionIcons } from "#lib/components/ui";
  import { db } from "#lib/db/db";
  import { api } from "#lib/api/client";
  import type { ExamRecord, ExamVersion, StudentRecord } from "#lib/db/schema";
  import { loadExamCompileContext } from "#lib/grading/omrTemplatePrep";
  import { defaultVersion, newVersion, nextRetakeLabel, versionsOf } from "#lib/exam/versions";
  import { buildExamLinkPayload, deriveVersion, splitByVersion } from "#lib/exam/versionContent";
  import { unbindVersion } from "#lib/exam/versionPrint";
  import { retakeAssignments } from "#lib/exam/versionAssign";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { sessionStore } from "#lib/stores/session";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { buildSubmissionMap } from "#lib/utils/studentLookup";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    /** Called with the new version once it is saved and the students are assigned; the caller reloads or navigates. */
    onDone?: (version: ExamVersion) => void;
  }

  let { onDone = () => {} }: Props = $props();

  let exam = $state.raw<ExamRecord | null>(null);
  let students = $state.raw<StudentRecord[]>([]);
  let chosen = $state.raw<Set<string>>(new Set());
  let datum = $state("");
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  // Without knowing the students nothing is assigned: Create stays off.
  let readFailed = $state(false);
  // Set once the retake is saved: a retry after a failed student save only repeats the assignment, never makes a second retake.
  let created = $state.raw<{ version: ExamVersion; baseId: string | null } | null>(null);

  let label = $derived(exam ? nextRetakeLabel(exam) : null);

  /** Opens the dialog for *target* (its students are read here unless *list* is given); reads who has a paper (a failed read is shown, never treated as "nobody"). */
  export async function open(target: ExamRecord, list?: StudentRecord[]) {
    exam = target;
    students = list ?? [];
    chosen = new Set();
    datum = "";
    error = "";
    readFailed = false;
    created = null;
    loading = true;
    try {
      const key = get(sessionStore).sessionKey;
      students = list ?? (await studentRepository.getByExamId(target.id, key));
      const map = await buildSubmissionMap(await submissionRepository.getByExamId(target.id, key), students);
      chosen = new Set(students.filter((st) => !map.has(st.pseudonymHmac)).map((st) => st.pseudonymHmac));
    } catch (err) {
      error = `${$t("lms.students.loadFailed")} ${err instanceof Error ? err.message : ""}`.trim();
      readFailed = true;
    } finally {
      loading = false;
    }
  }

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    chosen = next;
  };

  /** Derives and saves the next retake. Unplanned students go to the base version only when this is the exam's first retake (scanned papers cannot be re-assigned later, #405). */
  async function saveRetake(examId: string, key: CryptoKey | null): Promise<{ version: ExamVersion; baseId: string | null }> {
    const ctx = await loadExamCompileContext(examId, key);
    if (!ctx) throw new Error($t("exam.page.examNotFoundOrDeleted"));
    const stored = unbindVersion(ctx.exam);
    const version = newVersion(stored, "retake", datum.trim() || null);
    if (!version) throw new Error($t("versions.retakesFull"));
    const contents = splitByVersion(stored, ctx.allExercises ?? ctx.exercises, ctx.allMcGroups ?? ctx.mcGroups);
    const source = contents.get(defaultVersion(stored).id);
    if (!source) throw new Error($t("versions.print.retake.noSource"));
    const used = [...contents.values()].flatMap((c) => c.exercises.map((ex) => ex.id));
    contents.set(version.id, deriveVersion(source, version.id, ctx.libraryExercises, used));
    // Several versions are told apart only by their page codes; the server forces them on too.
    const next: ExamRecord = { ...stored, versions: [...versionsOf(stored), version], pageCodes: true };
    const { body, mcGroupRecords, examExerciseRecords } = buildExamLinkPayload(next, contents);
    // The local mirror follows only after the server took the links, so a failed PATCH leaves both as they were and a retry derives the same retake once (#458, #468).
    await api.patch(`/exams/${next.id}`, { ...body, page_codes: true }, { silentError: true });
    // One transaction: the links are deleted and written again, and an interruption between would leave the exam empty.
    await db.transaction("rw", [db.examExercises, db.examMcGroups], async () => {
      await db.examExercises.where("examId").equals(next.id).delete();
      await db.examExercises.bulkPut(examExerciseRecords);
      await db.examMcGroups.where("examId").equals(next.id).delete();
      if (mcGroupRecords.length > 0) await db.examMcGroups.bulkPut(mcGroupRecords);
    });
    emitExamChanged(next.id);
    return { version, baseId: versionsOf(stored).length === 1 ? defaultVersion(stored).id : null };
  }

  /** Closing after the retake was saved still tells the caller, so it shows the new version. */
  function close() {
    const done = created;
    exam = null;
    if (done) onDone(done.version);
  }

  async function create() {
    if (!exam) return;
    busy = true;
    error = "";
    try {
      const key = get(sessionStore).sessionKey;
      created ??= await saveRetake(exam.id, key);
      const { version, baseId } = created;
      // A student save replaces the whole sealed record: each keeps everything else.
      // Fresh rows: a save replaces the whole sealed record, and the list read at open may be outdated by now.
      const fresh = await studentRepository.getByExamId(exam.id, key);
      const changes = retakeAssignments(fresh, chosen, version.id, baseId);
      for (const st of fresh.filter((s) => changes.has(s.pseudonymHmac))) await studentRepository.save({ ...st, versionId: changes.get(st.pseudonymHmac) }, key); // NOSONAR: one row at a time
      exam = null;
      onDone(version);
    } catch (err) {
      error = `${$t("versions.print.retake.failed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      busy = false;
    }
  }
</script>

{#if exam}
  <Modal open={true} size="medium" title={$t("versions.print.retake.title")} onClose={busy ? undefined : close} {error}>
    <div class="flex min-w-0 flex-col gap-4">
      <p class="m-0 text-sm text-muted">{$t("versions.print.retake.intro", { label: label ?? "" })}</p>
      {#if !label}
        <Alert severity="warning">{$t("versions.retakesFull")}</Alert>
      {:else if loading}
        <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.share.loading")}</div>
      {:else}
        <Field compact label={$t("versions.retakeDate")} info={$t("versions.retakeDateHint")}>
          {#snippet children({ id })}
            <TextInput {id} size="sm" bind:value={datum} placeholder={exam?.datum ?? ""} disabled={busy} />
          {/snippet}
        </Field>
        <p class="m-0 text-sm font-medium">{$t("versions.print.retake.who", { count: chosen.size })}</p>
        <TableScroller maxHeight="max-h-72">
          <table class="data-table data-table-compact w-full">
            <tbody>
              {#each students as st (st.pseudonymHmac)}
                <tr>
                  <td class="w-8"><Checkbox checked={chosen.has(st.pseudonymHmac)} onChange={(on) => toggle(st.pseudonymHmac, on)} aria-label={st.studentName ?? ""} disabled={busy} /></td>
                  <td>{formatStudentName(st.studentName) || $t("grading.manual.roster.unnamed")}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </TableScroller>
      {/if}
    </div>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" icon={actionIcons.remove} disabled={busy} onClick={close}>{$t("common.cancel")}</Button>
      <Button icon={actionIcons.add} loading={busy} disabled={busy || loading || readFailed || (!label && !created)} onClick={create}>{$t("versions.print.retake.create", { label: label ?? "" })}</Button>
    {/snippet}
  </Modal>
{/if}
