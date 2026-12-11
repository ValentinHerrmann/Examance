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
  import { Alert, Badge, Button, Checkbox, ConfirmDialog, Modal, Spinner } from "#lib/components/ui";

  /** "Update…" of a forked exam (issue #251): the diff against its parent with a choice per exercise. Graded exercises and versions with submissions are read here from the repositories (both storage modes) and always kept. Opened through `open()`. */
  interface Props {
    /** The updated exam, after the mirror refresh was scheduled. */
    onDone: (exam: ExamRecord) => void;
  }

  let { onDone }: Props = $props();

  let target = $state.raw<ExamRecord | null>(null);
  let preview = $state.raw<ExamResyncPreview | null>(null);
  let names = $state.raw(new Map<string, ExerciseRecord>());
  let graded = $state.raw(new Set<string>());
  /** Fork versions that hold submissions; the server never drops them. */
  let scannedVersions = $state.raw(new Set<string>());
  /** Item keys whose box is ticked: take new or changed, drop removed. */
  let ticked = $state.raw(new Set<string>());
  let header = $state(true);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  /** Set when scores or submissions could not be read: what holds results is unknown, so nothing may be sent. */
  let blocked = $state(false);
  let askForce = $state(false);
  let seq = 0;

  export function open(exam: ExamRecord): void {
    target = exam;
    preview = null;
    error = "";
    askForce = false;
    void load(exam.id);
  }

  function close(): void {
    seq++;
    target = null;
    preview = null;
  }

  /** One key per diff row: the parent's row, else the own one. */
  const keyOf = (item: ExamResyncExercise) => item.sourceExerciseId ?? item.ownExerciseId ?? "";
  const isGraded = (item: ExamResyncExercise) => item.graded || (!!item.ownExerciseId && graded.has(item.ownExerciseId));

  async function load(examId: string): Promise<void> {
    const mine = ++seq;
    loading = true;
    blocked = false;
    const key = get(sessionStore).sessionKey;
    try {
      const [next, scores, submissions, own] = await Promise.all([
        examResyncPreview(examId),
        scoreRepository.getByExamId(examId, key).catch(() => null),
        submissionRepository.getByExamId(examId, key).catch(() => null),
        exerciseRepository.getByExamId(examId, key).catch(() => [] as ExerciseRecord[]),
      ]);
      if (mine !== seq) return;
      blocked = scores === null || submissions === null;
      if (blocked) error = translate("examSharing.resync.scoresFailed");
      graded = new Set((scores ?? []).map((s) => s.exerciseId));
      // A submission without a version belongs to the first one.
      const first = target ? versionsOf(target)[0]?.id : undefined;
      scannedVersions = new Set((submissions ?? []).map((s) => s.versionId ?? first).filter((id): id is string => !!id));
      names = new Map([...own, ...(next.source?.exercises ?? [])].map((ex) => [ex.id, ex]));
      preview = next;
      header = next.headerChanged;
      ticked = new Set(next.exercises.filter((item) => item.kind !== "unchanged" && !isGraded(item)).map(keyOf));
    } catch (err) {
      if (mine === seq) error = apiErrorMessage(err, translate("examSharing.resync.failed"));
    } finally {
      if (mine === seq) loading = false;
    }
  }

  function toggle(item: ExamResyncExercise, on: boolean): void {
    const next = new Set(ticked);
    if (on) next.add(keyOf(item));
    else next.delete(keyOf(item));
    ticked = next;
  }

  async function submit(force = false): Promise<void> {
    if (!target || !preview?.source || blocked) return;
    const exam = target;
    const items = preview.exercises;
    const take = items.filter((i) => (i.kind === "new" || i.kind === "changed") && !isGraded(i) && ticked.has(keyOf(i))).map((i) => i.sourceExerciseId!);
    // Graded rows always stay (results); a removed row stays unless its box asks to drop it.
    const keep = new Set([...graded, ...items.filter((i) => i.ownExerciseId && (isGraded(i) || (i.kind === "removed" && !ticked.has(keyOf(i))))).map((i) => i.ownExerciseId!)]);
    busy = true;
    error = "";
    try {
      const updated = await resyncExam(exam.id, { sourceFingerprint: preview.source.fingerprint, takeExerciseIds: take, keepExerciseIds: [...keep], keepVersionIds: [...scannedVersions], header, force });
      emitExamChanged(exam.id);
      scheduleExamMirror(get(sessionStore).sessionKey);
      askForce = false;
      close();
      onDone(updated);
    } catch (err) {
      if (err instanceof ApiError && err.code === "ERR_EXAM_LOCALLY_MODIFIED") {
        askForce = true;
      } else {
        askForce = false;
        error = apiErrorMessage(err, translate("examSharing.resync.failed"));
        // The parent moved on since the preview: show the new diff, keeping the message.
        if (err instanceof ApiError && err.code === "ERR_EXAM_SOURCE_CHANGED") {
          const message = error;
          await load(exam.id);
          error = message;
        }
      }
    } finally {
      busy = false;
    }
  }

  const KIND_KEYS = {
    new: "examSharing.resync.kindNew",
    changed: "examSharing.resync.kindChanged",
    unchanged: "examSharing.resync.kindUnchanged",
    removed: "examSharing.resync.kindRemoved",
  } as const;
  const TAKE_KEYS = { new: "examSharing.resync.takeNew", changed: "examSharing.resync.takeChanged", removed: "examSharing.resync.takeRemoved" } as const;
  const KIND_SEVERITY = { new: "info", changed: "warning", unchanged: "secondary", removed: "danger" } as const;

  function label(item: ExamResyncExercise): string {
    const ex = names.get(item.sourceExerciseId ?? "") ?? names.get(item.ownExerciseId ?? "");
    return ex?.name || $t("exercises.untitled");
  }
</script>

<Modal open={!!target} size="large" title={$t("examSharing.resync.title")} onClose={close} {error}>
  {#if loading && !preview}
    <div class="flex items-center gap-2 text-muted"><Spinner />{$t("examSharing.resync.loading")}</div>
  {:else if preview}
    <div class="flex flex-col gap-4 text-content">
      <p class="m-0 font-semibold">{target?.title || $t("dashboard.examList.untitledExam")}</p>
      {#if !preview.source}
        <Alert severity="warning">{$t("examSharing.resync.unavailable")}</Alert>
      {:else}
        <p class="m-0 text-sm text-muted">{$t("examSharing.resync.from", { email: preview.source.sharedByEmail })}</p>
        <p class="m-0">{$t("examSharing.resync.intro")}</p>
        {#if preview.state === "up_to_date" && !preview.locallyModified}
          <Alert severity="success">{$t("examSharing.resync.upToDate")}</Alert>
        {/if}
        {#if preview.locallyModified}
          <Alert severity="warning">{$t("examSharing.resync.locallyModified")}</Alert>
        {/if}
        <div class="flex flex-col gap-1 rounded-md border border-line p-3">
          <Checkbox bind:checked={header} label={$t("examSharing.resync.header")} />
          <p class="m-0 text-sm text-muted">{preview.headerChanged ? $t("examSharing.resync.headerChanged") : $t("examSharing.resync.headerUnchanged")}</p>
        </div>
        <h3 class="m-0 text-base font-semibold">{$t("examSharing.resync.exercises")}</h3>
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each preview.exercises as item (keyOf(item))}
            {@const done = isGraded(item)}
            <li class="flex min-w-0 flex-col gap-2 rounded-md border border-line p-3 sm:flex-row sm:items-center">
              <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span class="min-w-0 truncate font-medium">{label(item)}</span>
                <Badge size="xs" severity={KIND_SEVERITY[item.kind]}>{$t(KIND_KEYS[item.kind])}</Badge>
                {#if item.locallyModified}<Badge size="xs" severity="warning">{$t("examSharing.resync.editedHere")}</Badge>{/if}
              </div>
              {#if done && item.kind !== "unchanged"}
                <span class="text-sm text-muted">{$t("examSharing.resync.graded")}</span>
              {:else if item.kind !== "unchanged"}
                <Checkbox checked={ticked.has(keyOf(item))} label={$t(TAKE_KEYS[item.kind])} onChange={(on) => toggle(item, on)} />
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={close}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={!preview?.source || blocked || loading} onClick={() => submit(false)}>{$t("examSharing.resync.submit")}</Button>
  {/snippet}
</Modal>

<ConfirmDialog
  open={askForce}
  title={$t("examSharing.resync.forceTitle")}
  message={$t("examSharing.resync.forceBody")}
  confirmText={$t("examSharing.resync.forceConfirm")}
  cancelText={$t("common.cancel")}
  severity="danger"
  {busy}
  onConfirm={() => submit(true)}
  onCancel={() => (askForce = false)}
/>
