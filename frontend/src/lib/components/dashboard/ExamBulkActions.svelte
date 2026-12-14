<script lang="ts">
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import type { ExamRecord } from "#lib/db/schema";
  import { examRepository } from "#lib/repositories/examRepository";
  import { deleteKeepingStatistics } from "#lib/analytics/deleteKeepingStatistics";
  import { sessionStore } from "#lib/stores/session";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import { recordValue } from "#lib/utils/recentValues";
  import { generatedExamTitle } from "#lib/utils/examLabel";
  import type { BulkField, BulkItem } from "#lib/bulk/bulkEdit";
  import BulkEditDialog from "#lib/components/common/BulkEditDialog.svelte";
  import DeleteWithUsageModal from "#lib/components/common/DeleteWithUsageModal.svelte";
  import KeepStatisticsOption from "#lib/components/stats/KeepStatisticsOption.svelte";
  import ExamExportModal from "#lib/components/exam/ExamExportModal.svelte";

  /** The exam list's actions on one or several exams (issue #261): edit details, export, delete. Opened through `open()`; the single-exam menu uses the same delete and export. */
  interface Props {
    /** Submissions per exam, for the delete warning. */
    submissionCount: (examId: string) => number;
    /** Reloads the list after a change. */
    onChanged: () => Promise<void> | void;
    /** Called whenever a dialog closes, after a done action or a cancel. */
    onClose?: () => void;
  }

  let { submissionCount, onChanged, onClose }: Props = $props();

  type Kind = "edit" | "delete" | "export";
  let kind = $state<Kind | null>(null);
  let targets = $state.raw<ExamRecord[]>([]);
  let busy = $state(false);
  let error = $state("");
  let keepStatistics = $state(true);
  let statisticsRecords = $state.raw<Record<string, string>>({});

  export function open(next: Kind, exams: ExamRecord[]) {
    if (!exams.length) return;
    targets = exams;
    error = "";
    kind = next;
  }

  function close() {
    kind = null;
    targets = [];
    onClose?.();
  }

  const untitled = () => translate("dashboard.examList.untitledExam");
  const titleOf = (exam: ExamRecord) => exam.title || untitled();

  // Bulk-editable details: organising labels and the printed header, never per-exam content.
  const FIELD_KEYS = ["testart", "nr", "fach", "grade", "klasse", "course", "topic", "datum", "lehrernachname", "infoText"] as const;
  type FieldKey = (typeof FIELD_KEYS)[number];
  const STORAGE: Partial<Record<FieldKey, string>> = { testart: "exam.testart", fach: "exam.fach", grade: "exam.grade", klasse: "exam.klasse", topic: "exam.topic", lehrernachname: "exam.lehrernachname" };

  let fields = $derived<BulkField[]>(
    FIELD_KEYS.map((key) => ({
      key,
      label: key === "course" ? $t("dashboard.bulk.courseLabel") : $t(`exam.metadataEditor.${key}`),
      storageKey: STORAGE[key],
      maxlength: key === "nr" ? 10 : key === "topic" ? 200 : key === "infoText" ? undefined : 100,
      multiline: key === "infoText",
    })),
  );
  let items = $derived<BulkItem[]>(targets.map((exam) => ({ id: exam.id, title: titleOf(exam), values: Object.fromEntries(FIELD_KEYS.map((k) => [k, exam[k] ?? ""])) })));

  /** The exam with the patch applied; a generated title follows the new details, a custom one stays. */
  function edited(exam: ExamRecord, patch: Record<string, string>): ExamRecord | null {
    const next: ExamRecord = { ...exam };
    for (const key of FIELD_KEYS) if (key in patch) next[key] = patch[key];
    const titleWasGenerated = !exam.title?.trim() || exam.title === generatedExamTitle(exam, untitled());
    if (titleWasGenerated) next.title = generatedExamTitle(next, untitled());
    const changed = FIELD_KEYS.some((k) => (next[k] ?? "") !== (exam[k] ?? ""));
    return changed ? next : null;
  }

  async function applyEdit(patch: Record<string, string>) {
    busy = true;
    error = "";
    const failed: string[] = [];
    const key = get(sessionStore).sessionKey;
    for (const exam of targets) {
      const next = edited(exam, patch);
      if (!next) continue;
      try {
        await examRepository.save(next, key); // NOSONAR: one PATCH at a time, so a failure is reported per exam
      } catch (err) {
        failed.push(`${titleOf(exam)} (${(err as Error)?.message ?? err})`);
      }
    }
    for (const [field, storageKey] of Object.entries(STORAGE)) if (patch[field]) recordValue(storageKey, patch[field]);
    busy = false;
    await onChanged();
    if (failed.length) error = translate("common.bulk.failedItems", { items: failed.join(", ") });
    else close();
  }

  let withSubmissions = $derived(targets.filter((exam) => submissionCount(exam.id) > 0));

  async function confirmDelete() {
    busy = true;
    error = "";
    const failed: string[] = [];
    let keepFailed: string[] = [];
    try {
      // One trash entry for the whole action (issue #125); the keep choice reaches only deleted exams (#472).
      const group = newTrashGroup();
      const outcome = await deleteKeepingStatistics(targets.map((exam) => exam.id), statisticsRecords, keepStatistics, (id) => examRepository.delete(id, { group }));
      const byId = new Map(targets.map((exam) => [exam.id, exam]));
      for (const { examId, error: err } of outcome.deleteFailed) failed.push(`${titleOf(byId.get(examId)!)} (${(err as Error)?.message ?? err})`);
      keepFailed = outcome.keepFailed.map((id) => titleOf(byId.get(id)!));
    } catch (err) {
      failed.push((err as Error)?.message ?? String(err));
    } finally {
      busy = false;
    }
    await onChanged();
    const messages = [];
    if (failed.length) messages.push(translate("dashboard.bulk.deleteFailedSome", { items: failed.join(", ") }));
    if (keepFailed.length) messages.push(translate("stats.keepOption.saveFailed", { items: keepFailed.join(", ") }));
    if (messages.length) error = messages.join(" ");
    else close();
  }

  let single = $derived(targets.length === 1 ? targets[0] : null);
</script>

{#if kind === "edit"}
  <BulkEditDialog
    title={$t("dashboard.bulk.editTitle", { count: targets.length })}
    {fields}
    {items}
    applyLabel={(count) => $t("dashboard.bulk.apply", { count })}
    {busy}
    {error}
    onApply={applyEdit}
    onClose={close}
  />
{:else if kind === "export"}
  <ExamExportModal exams={targets.map((exam) => ({ ...exam, title: exam.title ?? "" }))} onClose={close} />
{/if}

<DeleteWithUsageModal
  open={kind === "delete"}
  title={single ? $t("dashboard.deleteModal.title", { title: titleOf(single) }) : $t("dashboard.bulk.deleteTitle", { count: targets.length })}
  usageTitle={$t("dashboard.deleteModal.warningTitle")}
  usageText={withSubmissions.length === 0
    ? ""
    : single
      ? $t("dashboard.deleteModal.usageInfo", { count: submissionCount(single.id) })
      : $t("dashboard.bulk.deleteUsage", { count: withSubmissions.length })}
  usageHint={$t("dashboard.deleteModal.usageWarning")}
  items={single ? [] : withSubmissions.map((exam) => ({ id: exam.id, title: titleOf(exam), meta: $t("dashboard.bulk.examMeta", { count: submissionCount(exam.id) }) }))}
  plainText={single ? $t("dashboard.deleteModal.confirmPlain") : $t("dashboard.bulk.deleteConfirm", { count: targets.length })}
  restoreHint={$t("common.trashHint", { days: TRASH_DAYS })}
  {busy}
  {error}
  onConfirm={confirmDelete}
  onClose={close}
>
  <KeepStatisticsOption examIds={kind === "delete" ? targets.map((exam) => exam.id) : []} bind:keep={keepStatistics} bind:records={statisticsRecords} />
</DeleteWithUsageModal>
