<script lang="ts">
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { ApiError, apiErrorMessage } from "#lib/api/client";
  import {
    examResyncPreview,
    fetchSharedExamLogo,
    loadExamStructure,
    resyncExam,
    resyncMergePreview,
    type ExamResyncExercise,
    type ExamResyncPick,
    type ExamResyncPreview,
  } from "#lib/api/examSharing";
  import { examRepository } from "#lib/repositories/examRepository";
  import { loadExamLogoPreview } from "#lib/latex/logo";
  import type { ExamRecord, ExerciseRecord } from "#lib/db/schema";
  import { exerciseRepository } from "#lib/repositories/exerciseRepository";
  import { loadResultsInUse } from "#lib/exam/resultsInUse";
  import { scheduleExamMirror } from "#lib/services/examSync";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { sessionStore } from "#lib/stores/session";
  import { ConfirmDialog } from "#lib/components/ui";
  import ResyncModal, { type ExamResyncExtra, type ExamResyncView, type ResyncSection } from "#lib/components/exercise-library/ResyncModal.svelte";

  /** "Update…" of a forked exam (issue #251): loads the diff against its parent and shows it in `ResyncModal kind="exam"` (fields, structure, exercises, the parent's removals, a compiled preview). Graded exercises and versions with submissions come from `loadResultsInUse` (both storage modes) and are always kept. Opened through `open()`. */
  interface Props {
    /** The updated exam, after the mirror refresh was scheduled. */
    onDone: (exam: ExamRecord) => void;
  }

  let { onDone }: Props = $props();

  let target = $state.raw<ExamRecord | null>(null);
  let preview = $state.raw<ExamResyncPreview | null>(null);
  let view = $state.raw<ExamResyncView | null>(null);
  let graded = $state.raw(new Set<string>());
  /** Fork versions that hold submissions; the server never drops them. */
  let scannedVersions = $state.raw(new Set<string>());
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  /** The last choice, resent with `force` once the teacher agrees to overwrite own edits. */
  let pending = $state.raw<{ selected: Set<string>; overrides: Record<string, string>; extra: ExamResyncExtra } | null>(null);
  let askForce = $state(false);
  let seq = 0;

  export function open(exam: ExamRecord): void {
    target = exam;
    preview = null;
    view = null;
    error = "";
    askForce = false;
    void load(exam.id);
  }

  function close(): void {
    seq++;
    target = null;
    preview = null;
    view = null;
  }

  /** One key per diff row: the parent's row, else the own one. */
  const keyOf = (item: ExamResyncExercise) => item.sourceExerciseId ?? item.ownExerciseId ?? "";
  const isGraded = (item: ExamResyncExercise) => item.graded || (!!item.ownExerciseId && graded.has(item.ownExerciseId));

  function sectionOf(item: ExamResyncExercise, byId: Map<string, ExerciseRecord>): ResyncSection {
    const own = item.ownExerciseId ? byId.get(item.ownExerciseId) : undefined;
    const source = item.sourceExerciseId ? byId.get(item.sourceExerciseId) : undefined;
    const kept = isGraded(item) && item.kind !== "unchanged";
    let choice: ResyncSection["choice"] = null;
    if (!kept && (item.kind === "new" || item.kind === "changed")) choice = "take";
    // Only what the parent removed is offered; the fork's own additions always stay.
    else if (!kept && item.kind === "removed" && item.droppable) choice = "remove";
    const pointsDiffer = item.kind === "changed" && !!own && !!source && own.maxPoints !== source.maxPoints;
    return {
      key: keyOf(item),
      label: (source ?? own)?.name || translate("exercises.untitled"),
      kind: item.kind,
      choice,
      mine: own?.latexBody ?? "",
      theirs: source?.latexBody ?? "",
      points: pointsDiffer ? { own: own!.maxPoints, source: source!.maxPoints } : undefined,
      editedHere: item.locallyModified,
      kept,
      sourceId: item.sourceExerciseId,
      ownId: item.ownExerciseId,
    };
  }

  async function load(examId: string): Promise<void> {
    const mine = ++seq;
    loading = true;
    const key = get(sessionStore).sessionKey;
    try {
      const [next, used, own, full] = await Promise.all([
        examResyncPreview(examId),
        target ? loadResultsInUse(target, key) : Promise.resolve(null),
        exerciseRepository.getByExamId(examId, key).catch(() => [] as ExerciseRecord[]),
        // The list passes a summary; the full record carries every header field.
        examRepository.getById(examId, key).catch(() => undefined),
      ]);
      if (mine !== seq) return;
      // The fork's rows are named by the parent's ids, so the outline compares like with like.
      const toSource = new Map(next.exercises.filter((i) => i.ownExerciseId && i.sourceExerciseId).map((i) => [i.ownExerciseId!, i.sourceExerciseId!]));
      const ownStructure = next.structureChanged ? await loadExamStructure(examId, (id) => toSource.get(id) ?? id).catch(() => null) : null;
      if (mine !== seq) return;
      const blocked = used === null;
      if (blocked) error = translate("examSharing.resync.scoresFailed");
      graded = used?.gradedExerciseIds ?? new Set();
      scannedVersions = used?.versionsWithSubmissions ?? new Set();
      const byId = new Map([...own, ...(next.source?.exercises ?? [])].map((ex) => [ex.id, ex]));
      preview = next;
      view = {
        title: target?.title || translate("dashboard.examList.untitledExam"),
        sourceEmail: next.source ? next.source.sharedByEmail : null,
        upToDate: next.state === "up_to_date",
        locallyModified: next.locallyModified,
        fields: next.changedFields,
        structure: next.structureChanged,
        current: full ?? target,
        proposed: next.source?.exam ?? null,
        outline: next.sourceStructure && ownStructure ? { current: ownStructure, proposed: next.sourceStructure } : null,
        logos: next.source ? { current: async () => (await loadExamLogoPreview(examId)).bytes, proposed: () => fetchSharedExamLogo(next.source!.id) } : undefined,
        blocked,
        sections: next.exercises.map((item) => sectionOf(item, byId)),
      };
    } catch (err) {
      if (mine === seq) error = apiErrorMessage(err, translate("examSharing.resync.failed"));
    } finally {
      if (mine === seq) loading = false;
    }
  }

  /** The update's take, drop and overrides from the dialog's ticks; graded rows are never taken or dropped. */
  function pickOf(items: ExamResyncExercise[], selected: Set<string>, overrides: Record<string, string>, extra: ExamResyncExtra): ExamResyncPick {
    const take = items.filter((i) => (i.kind === "new" || i.kind === "changed") && !isGraded(i) && selected.has(keyOf(i))).map((i) => i.sourceExerciseId!);
    const drop = items.filter((i) => i.kind === "removed" && i.droppable && i.ownExerciseId && !isGraded(i) && selected.has(keyOf(i))).map((i) => i.ownExerciseId!);
    // Row keys of taken exercises are their source ids, which is what the server expects.
    const sent = Object.fromEntries(Object.entries(overrides).filter(([id]) => take.includes(id)));
    return { takeExerciseIds: take, overrides: sent, fields: extra.fields, structure: extra.structure, dropExerciseIds: drop };
  }

  function loadPreview(selected: Set<string>, overrides: Record<string, string>, extra: ExamResyncExtra) {
    if (!target || !preview) return Promise.reject(new Error(translate("examSharing.resync.failed")));
    return resyncMergePreview(target.id, pickOf(preview.exercises, selected, overrides, extra));
  }

  async function submit(selected: Set<string>, overrides: Record<string, string>, extra: ExamResyncExtra, force = false): Promise<void> {
    if (!target || !preview?.source || view?.blocked) return;
    const exam = target;
    const items = preview.exercises;
    // Graded rows always stay (results).
    const keep = new Set([...graded, ...items.filter((i) => i.ownExerciseId && isGraded(i)).map((i) => i.ownExerciseId!)]);
    pending = { selected, overrides, extra };
    busy = true;
    error = "";
    try {
      const updated = await resyncExam(exam.id, { ...pickOf(items, selected, overrides, extra), sourceFingerprint: preview.source.fingerprint, keepExerciseIds: [...keep], keepVersionIds: [...scannedVersions], force });
      emitExamChanged(exam.id);
      scheduleExamMirror(get(sessionStore).sessionKey);
      askForce = false;
      close();
      onDone(updated);
    } catch (err) {
      askForce = err instanceof ApiError && err.code === "ERR_EXAM_LOCALLY_MODIFIED";
      if (askForce) return;
      error = apiErrorMessage(err, translate("examSharing.resync.failed"));
      // The parent moved on since the preview: show the new diff, keeping the message.
      if (err instanceof ApiError && err.code === "ERR_EXAM_SOURCE_CHANGED") {
        const message = error;
        await load(exam.id);
        error = message;
      }
    } finally {
      busy = false;
    }
  }
</script>

<ResyncModal
  open={!!target}
  kind="exam"
  exam={view}
  busy={busy || loading}
  {error}
  {loadPreview}
  onApply={(selected, overrides, extra) => submit(selected, overrides, extra)}
  onClose={close}
/>

<ConfirmDialog
  open={askForce}
  title={$t("examSharing.resync.forceTitle")}
  message={$t("examSharing.resync.forceBody")}
  confirmText={$t("examSharing.resync.forceConfirm")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={() => pending && submit(pending.selected, pending.overrides, pending.extra, true)}
  onCancel={() => (askForce = false)}
/>
