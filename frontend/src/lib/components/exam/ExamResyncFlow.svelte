<script lang="ts">
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { ApiError, apiErrorMessage } from "#lib/api/client";
  import { examResyncPreview, resyncExam, type ExamResyncExercise, type ExamResyncPreview } from "#lib/api/examSharing";
  import type { ExamRecord, ExerciseRecord } from "#lib/db/schema";
  import { exerciseRepository } from "#lib/repositories/exerciseRepository";
  import { scoreRepository } from "#lib/repositories/scoreRepository";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { versionsOf } from "#lib/exam/versions";
  import { scheduleExamMirror } from "#lib/services/examSync";
  import { emitExamChanged } from "#lib/stores/examChanges";
  import { sessionStore } from "#lib/stores/session";
  import { ConfirmDialog } from "#lib/components/ui";
  import ResyncModal, { type ExamResyncView, type ResyncSection } from "#lib/components/exercise-library/ResyncModal.svelte";

  /** "Update…" of a forked exam (issue #251): loads the diff against its parent and shows it in `ResyncModal kind="exam"`. Graded exercises and versions with submissions are read here from the repositories (both storage modes) and always kept. Opened through `open()`. */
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
  let pending = $state.raw<{ selected: Set<string>; overrides: Record<string, string>; header: boolean } | null>(null);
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
    else if (!kept && item.kind === "removed") choice = "remove";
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
    };
  }

  async function load(examId: string): Promise<void> {
    const mine = ++seq;
    loading = true;
    const key = get(sessionStore).sessionKey;
    try {
      const [next, scores, submissions, own] = await Promise.all([
        examResyncPreview(examId),
        scoreRepository.getByExamId(examId, key).catch(() => null),
        submissionRepository.getByExamId(examId, key).catch(() => null),
        exerciseRepository.getByExamId(examId, key).catch(() => [] as ExerciseRecord[]),
      ]);
      if (mine !== seq) return;
      const blocked = scores === null || submissions === null;
      if (blocked) error = translate("examSharing.resync.scoresFailed");
      graded = new Set((scores ?? []).map((s) => s.exerciseId));
      // A submission without a version belongs to the first one.
      const first = target ? versionsOf(target)[0]?.id : undefined;
      scannedVersions = new Set((submissions ?? []).map((s) => s.versionId ?? first).filter((id): id is string => !!id));
      const byId = new Map([...own, ...(next.source?.exercises ?? [])].map((ex) => [ex.id, ex]));
      preview = next;
      view = {
        title: target?.title || translate("dashboard.examList.untitledExam"),
        sourceEmail: next.source ? next.source.sharedByEmail : null,
        upToDate: next.state === "up_to_date",
        locallyModified: next.locallyModified,
        headerChanged: next.headerChanged,
        blocked,
        sections: next.exercises.map((item) => sectionOf(item, byId)),
      };
    } catch (err) {
      if (mine === seq) error = apiErrorMessage(err, translate("examSharing.resync.failed"));
    } finally {
      if (mine === seq) loading = false;
    }
  }

  async function submit(selected: Set<string>, overrides: Record<string, string>, header: boolean, force = false): Promise<void> {
    if (!target || !preview?.source || view?.blocked) return;
    const exam = target;
    const items = preview.exercises;
    const take = items.filter((i) => (i.kind === "new" || i.kind === "changed") && !isGraded(i) && selected.has(keyOf(i))).map((i) => i.sourceExerciseId!);
    // Graded rows always stay (results); a removed row stays unless its box asks to drop it.
    const keep = new Set([...graded, ...items.filter((i) => i.ownExerciseId && (isGraded(i) || (i.kind === "removed" && !selected.has(keyOf(i))))).map((i) => i.ownExerciseId!)]);
    // Row keys of taken exercises are their source ids, which is what the server expects.
    const sent = Object.fromEntries(Object.entries(overrides).filter(([id]) => take.includes(id)));
    pending = { selected, overrides, header };
    busy = true;
    error = "";
    try {
      const updated = await resyncExam(exam.id, { sourceFingerprint: preview.source.fingerprint, takeExerciseIds: take, keepExerciseIds: [...keep], keepVersionIds: [...scannedVersions], header, overrides: sent, force });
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
  onApply={(selected, overrides, header) => submit(selected, overrides, header)}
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
  onConfirm={() => pending && submit(pending.selected, pending.overrides, pending.header, true)}
  onCancel={() => (askForce = false)}
/>
