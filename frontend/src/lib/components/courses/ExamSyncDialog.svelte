<script lang="ts">
  /** Takes the linked course's students into the exam, or brings the exam's list up to date (issue #374): a preview of new, changed and left students first, nothing written before the teacher confirms. Scanned students are never removed. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, Modal, Spinner } from "#lib/components/ui";
  import type { StudentRecord } from "#lib/db/schema";
  import { loadRoster, membersOf } from "#lib/courses/courseRoster";
  import { applyExamSync, planExamSync, type SyncPlan } from "#lib/courses/examSync";
  import { sessionStore } from "#lib/stores/session";
  import { Selection } from "#lib/utils/selection.svelte";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    examId: string;
    courseId: string;
    students: readonly StudentRecord[];
    hasSubmission: (student: StudentRecord) => boolean;
    onDone: () => void;
    onClose: () => void;
  }

  let { examId, courseId, students, hasSubmission, onDone, onClose }: Props = $props();

  let plan = $state.raw<SyncPlan | null>(null);
  let courseTitle = $state("");
  const removeLeft = new Selection();
  let busy = $state(false);
  let error = $state("");

  const FIELD_KEYS = {
    studentName: "lms.students.colName",
    studentNumber: "lms.students.colNumber",
    email: "lms.students.colEmail",
    mebisId: "lms.students.colMebisId",
    artemisId: "lms.students.colArtemisId",
    timeExtension: "lms.students.colExtension",
    largePrint: "lms.students.colLargePrint",
    classPosition: "grading.manual.roster.colNum",
    link: "courses.sync.fieldLink",
  } as const;
  const fieldLabel = (f: string) => $t(FIELD_KEYS[f as keyof typeof FIELD_KEYS] ?? "courses.sync.fieldLink");

  onMount(async () => {
    try {
      const data = await loadRoster(get(sessionStore).sessionKey);
      courseTitle = data.courses.find((c) => c.id === courseId)?.title ?? "";
      plan = planExamSync(students, membersOf(courseId, data), hasSubmission);
      removeLeft.set(plan.left.filter((l) => !l.scanned).map((l) => l.row.pseudonymHmac));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  });

  let nothing = $derived(!!plan && !plan.add.length && !plan.update.length && !plan.left.some((l) => !l.scanned));

  async function apply() {
    if (!plan) return;
    busy = true;
    error = "";
    try {
      await applyExamSync(examId, plan, removeLeft.ids, get(sessionStore).sessionKey);
      onDone();
    } catch (err) {
      error = `${$t("courses.sync.failed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={true} size="medium" title={$t("courses.sync.title", { course: courseTitle })} onClose={busy ? undefined : onClose} {error}>
  {#if !plan}
    {#if !error}<div class="flex justify-center py-6"><Spinner /></div>{/if}
  {:else}
    <div class="flex min-w-0 flex-col gap-3 text-sm" aria-live="polite">
      <p class="m-0 text-muted">{$t("courses.sync.intro")}</p>
      <p class="m-0 font-semibold">{$t("courses.sync.counts", { add: plan.add.length, update: plan.update.length, unchanged: plan.unchanged })}</p>
      {#if plan.add.length}
        <p class="m-0">{$t("courses.sync.newNames", { names: plan.add.map((m) => formatStudentName(m.student.studentName)).join(", ") })}</p>
      {/if}
      {#if plan.update.length}
        <ul class="m-0 max-h-40 list-none overflow-auto p-0">
          {#each plan.update as u (u.row.pseudonymHmac)}
            <li class="flex flex-wrap gap-x-2"><span>{formatStudentName(u.member.student.studentName)}</span><span class="text-muted">{u.fields.map(fieldLabel).join(" · ")}</span></li>
          {/each}
        </ul>
      {/if}
      {#if plan.left.length}
        <div class="flex flex-col gap-1">
          <p class="m-0 font-semibold">{$t("courses.sync.leftHeading")}</p>
          {#each plan.left as l (l.row.pseudonymHmac)}
            {#if l.scanned}
              <p class="m-0 text-muted">{$t("courses.sync.leftScanned", { name: formatStudentName(l.row.studentName) })}</p>
            {:else}
              <Checkbox checked={removeLeft.has(l.row.pseudonymHmac)} onChange={(on) => removeLeft.toggle(l.row.pseudonymHmac, on)} disabled={busy}
                label={$t("courses.sync.removeLeft", { name: formatStudentName(l.row.studentName) })} />
            {/if}
          {/each}
        </div>
      {/if}
      {#if nothing}<Alert severity="success">{$t("courses.sync.nothing")}</Alert>{/if}
    </div>
  {/if}
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button icon={faArrowsRotate} loading={busy} disabled={busy || !plan || nothing} onClick={apply}>{$t("courses.sync.apply")}</Button>
  {/snippet}
</Modal>
