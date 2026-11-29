<script lang="ts">
  /** "Create retake" on the Students step (issues #339, #348): the next retake version, filled from the first version with other variants of equal points, for the chosen students (preselected: those without a paper). Opened through `open()`. */
  import { goto } from "$app/navigation";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, Field, Modal, Spinner, TableScroller, TextInput, actionIcons } from "#lib/components/ui";
  import { db } from "#lib/db/db";
  import { api } from "#lib/api/client";
  import type { ExamRecord, StudentRecord } from "#lib/db/schema";
  import { loadExamCompileContext } from "#lib/grading/omrTemplatePrep";
  import { defaultVersion, newVersion, nextRetakeLabel, versionsOf } from "#lib/exam/versions";
  import { buildExamLinkPayload, deriveVersion, splitByVersion } from "#lib/exam/versionContent";
  import { unbindVersion } from "#lib/exam/versionPrint";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { sessionStore } from "#lib/stores/session";
  import { buildSubmissionMap } from "#lib/utils/studentLookup";
  import { formatStudentName } from "#lib/utils/studentQr";
  import { contentHref } from "#lib/utils/links";

  interface Props {
    /** The Students step reloads its list after the students were assigned. */
    onDone?: () => void;
  }

  let { onDone = () => {} }: Props = $props();

  let exam = $state.raw<ExamRecord | null>(null);
  let students = $state.raw<StudentRecord[]>([]);
  let chosen = $state.raw<Set<string>>(new Set());
  let datum = $state("");
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");

  let label = $derived(exam ? nextRetakeLabel(exam) : null);

  /** Opens the dialog for *target*; reads who has a paper (a failed read is shown, never treated as "nobody"). */
  export async function open(target: ExamRecord, list: StudentRecord[]) {
    exam = target;
    students = list;
    chosen = new Set();
    datum = "";
    error = "";
    loading = true;
    try {
      const key = get(sessionStore).sessionKey;
      const map = await buildSubmissionMap(await submissionRepository.getByExamId(target.id, key), list);
      chosen = new Set(list.filter((st) => !map.has(st.pseudonymHmac)).map((st) => st.pseudonymHmac));
    } catch (err) {
      error = `${$t("lms.students.loadFailed")} ${err instanceof Error ? err.message : ""}`.trim();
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

  async function create() {
    if (!exam) return;
    busy = true;
    error = "";
    try {
      const key = get(sessionStore).sessionKey;
      const ctx = await loadExamCompileContext(exam.id, key);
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
      // One transaction: the links are deleted and written again, and an interruption between would leave the exam empty.
      await db.transaction("rw", [db.examExercises, db.examMcGroups], async () => {
        await db.examExercises.where("examId").equals(next.id).delete();
        await db.examExercises.bulkPut(examExerciseRecords);
        await db.examMcGroups.where("examId").equals(next.id).delete();
        if (mcGroupRecords.length > 0) await db.examMcGroups.bulkPut(mcGroupRecords);
      });
      await api.patch(`/exams/${next.id}`, { ...body, page_codes: true }, { silentError: true });
      // A student save replaces the whole sealed record: each keeps everything else.
      for (const st of students.filter((s) => chosen.has(s.pseudonymHmac))) await studentRepository.save({ ...st, versionId: version.id }, key); // NOSONAR: one row at a time
      const examId = exam.id;
      exam = null;
      onDone();
      await goto(`${contentHref(examId)}?v=${encodeURIComponent(version.label)}`);
    } catch (err) {
      error = `${$t("versions.print.retake.failed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      busy = false;
    }
  }
</script>

{#if exam}
  <Modal open={true} size="medium" title={$t("versions.print.retake.title")} onClose={busy ? undefined : () => (exam = null)} {error}>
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
      <Button variant="outlined" severity="secondary" icon={actionIcons.remove} disabled={busy} onClick={() => (exam = null)}>{$t("common.cancel")}</Button>
      <Button icon={actionIcons.add} loading={busy} disabled={busy || loading || !label} onClick={create}>{$t("versions.print.retake.create", { label: label ?? "" })}</Button>
    {/snippet}
  </Modal>
{/if}
