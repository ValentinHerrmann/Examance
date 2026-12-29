<script lang="ts">
  import { tick, untrack } from "svelte";
  import { failureText } from "#lib/utils/errorText";
  import { faCheck, faFileCsv, faPaste } from "@fortawesome/free-solid-svg-icons";
  /** Imports a class list into a course (issues #209, #374): a Mebis CSV, a pasted or typed list, or an Artemis course. Shows what changes before anything is written. With `onClose` it is a dialog that asks before input is lost, else it stands on the page (an empty course). */
  import { t, translate } from "#lib/i18n";
  import { guardLeave } from "#lib/stores/navigationStore";
  import { Button, ConfirmDialog, Modal, Select, TabPanel, Tabs, actionIcons } from "#lib/components/ui";
  import ArtemisConnect from "#lib/components/lms/ArtemisConnect.svelte";
  import ClassListFile from "#lib/components/lms/ClassListFile.svelte";
  import type { ArtemisStudent } from "#lib/api/integrations";
  import type { StudentRecord } from "#lib/db/schema";
  import type { Contact } from "#lib/lms/contacts";
  import { resolveImport, type ImportPlan } from "#lib/students/classList";
  import { importMismatches, newImportProgress, planCourseImport, restartProgress, type CourseMember, type ImportProgress } from "#lib/courses/courseRoster";
  import { createDirtyClose } from "#lib/utils/dirtyClose.svelte";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    members: readonly CourseMember[];
    /** The import was written; the page reloads its students and says how many came in. */
    onImported: (result: { add: number; update: number }) => void;
    /** Writes the plan (into a course, issue #374: exams take their students from a course) and notes each row in *progress*. */
    apply: (plan: ImportPlan, progress: ImportProgress) => Promise<void>;
    /** Reloads `members` after a failed import without leaving the page; never throws, false when it could not. */
    refresh: () => Promise<boolean>;
    /** Shows the import as a dialog and closes it. */
    onClose?: () => void;
    /** A text, a preview, a save or an error is open: the page must keep the import mounted. */
    active?: boolean;
  }

  let { members, onImported, apply: applyPlan, refresh, onClose, active = $bindable(false) }: Props = $props();
  const panelId = $props.id();

  let pending = $state.raw<{ plan: ImportPlan; source: string } | null>(null);
  let source = $state<"file" | "paste" | "artemis">("file");
  let sources = $derived([
    { id: "file", label: $t("lms.students.import.sourceFile"), icon: faFileCsv },
    { id: "paste", label: $t("lms.students.import.sourcePaste"), icon: faPaste },
    { id: "artemis", label: $t("lms.students.import.sourceArtemis"), icon: actionIcons.download },
  ]);
  /** The typed or pasted list, kept while another source is shown. */
  let text = $state("");
  let saving = $state(false);
  let error = $state("");
  /** The teacher's pick per same-name row (#468): a student's key, NEW_STUDENT, or "" while open. */
  let picks = $state<string[]>([]);
  const NEW_STUDENT = "new";
  /** What the shown list has already written; a new list starts over. */
  let progress = newImportProgress();
  /** The reload after a failure failed too: `members` lacks what was saved. */
  let rosterBehind = false;
  let errorLine: HTMLElement | undefined = $state();
  let inlineRoot: HTMLElement | undefined = $state();

  let mismatches = $derived(pending ? importMismatches(pending.plan, members, picks) : { missing: [], left: [] });
  const names = (list: readonly CourseMember[]) => list.map((m) => formatStudentName(m.student.studentName)).join(", ");

  const isDirty = () => pending !== null || text.trim() !== "";
  const dirtyClose = createDirtyClose({ isDirty, onClose: () => onClose?.() });
  // A click on another page or Back must not lose the list either.
  guardLeave(isDirty, () => [translate("lms.students.import.discardMessage"), { title: translate("lms.students.import.discardTitle"), confirmText: translate("lms.students.import.discard"), severity: "danger" }]);
  const requestClose = () => {
    if (!saving) dirtyClose.request();
  };

  /** Drops the preview on the page; the focus goes back to the source tabs, since its button is gone. */
  async function dropPreview() {
    pending = null;
    error = "";
    await tick();
    inlineRoot?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }

  function received(contacts: Contact[], source: string) {
    error = "";
    progress = restartProgress(progress, contacts, rosterBehind);
    show(planCourseImport(contacts, members, progress), source);
  }

  function show(plan: ImportPlan, source: string) {
    picks = plan.ambiguous.map(() => "");
    pending = { plan, source };
  }

  let unpicked = $derived(picks.some((p) => !p));

  /** A student to tell same-name students apart: number in the list, then e-mail or LMS id. */
  const candidateLabel = (s: StudentRecord) =>
    [formatStudentName(s.studentName), s.classPosition && `${$t("lms.students.colNumberShort")} ${s.classPosition}`, s.email ?? s.mebisId ?? s.artemisId ?? s.studentNumber].filter(Boolean).join(" · ");

  const fromArtemis = (list: ArtemisStudent[]) => received(list.map((s) => ({ name: s.name, id: String(s.id), email: s.email, login: s.login, source: "artemis" as const })), "Artemis");

  async function apply() {
    if (!pending) return;
    const { plan, source } = pending;
    const chosen = picks.map((p) => (p === NEW_STUDENT ? null : p));
    plan.ambiguous.forEach(({ contact }, i) => progress.picks.set(contact, chosen[i]));
    saving = true;
    error = "";
    try {
      await applyPlan(resolveImport(plan, chosen), progress);
      pending = null;
      text = "";
      onImported({ add: progress.added.size, update: progress.updated.size });
    } catch (err) {
      // The rows already saved are in the course now: plan only the rest, so a retry creates nobody twice.
      rosterBehind = !(await refresh());
      show(planCourseImport(plan.order, members, progress), source);
      const saved = progress.added.size + progress.updated.size;
      error = `${failureText($t("lms.students.import.failed"), err)} ${$t("lms.students.import.savedSoFar", { count: saved })}`;
      // The button was disabled while saving, so the focus is gone: the reason takes it.
      await tick();
      errorLine?.focus();
    } finally {
      saving = false;
    }
  }

  $effect.pre(() => {
    const now = isDirty() || saving || error !== "";
    untrack(() => (active = now));
  });
</script>

{#snippet buttons(size: "sm" | "md")}
  {#if pending}
    {@const plan = pending.plan}
    <Button {size} icon={faCheck} loading={saving} disabled={saving || unpicked || !(error || plan.add.length + plan.update.length + plan.ambiguous.length)} onClick={apply}>{$t("lms.students.import.apply")}</Button>
  {/if}
{/snippet}

{#snippet body()}
  <div class="flex min-w-0 flex-col gap-4">
    <p class="m-0 text-sm text-muted">{$t("courses.import.intro")}</p>
    <!-- Three ways to the same result: one choice, one panel (issue #212). -->
    <Tabs compact items={sources} value={source} label={$t("lms.students.import.title")} {panelId} onChange={(id) => (source = id as typeof source)} />
    <TabPanel id={panelId} value={source}>
      {#if source === "file"}
        <ClassListFile disabled={saving} variant={pending ? "outlined" : "solid"} onContacts={received} />
      {:else if source === "paste"}
        <ClassListFile mode="paste" disabled={saving} variant={pending ? "outlined" : "solid"} bind:text onContacts={received} />
      {:else}
        <!-- Reading a class list from Artemis needs no delivery switch (issue #443). -->
        <ArtemisConnect disabled={saving} onLoaded={fromArtemis} />
      {/if}
    </TabPanel>

    {#if pending}
      {@const plan = pending.plan}
      <div class="flex flex-col gap-2 border-t border-line pt-3 text-sm" aria-live="polite">
        <p class="m-0 font-semibold">{$t("lms.students.import.preview", { source: pending.source })}</p>
        <p class="m-0">{$t("lms.students.import.counts", { add: plan.add.length, update: plan.update.length, unchanged: plan.unchanged })}</p>
        {#if plan.add.length}
          <p class="m-0 text-muted">{$t("lms.students.import.newNames", { names: plan.add.map((c) => formatStudentName(c.name)).join(", ") })}</p>
        {/if}
        {#if plan.update.length}
          <ul class="m-0 max-h-40 list-none overflow-auto p-0">
            {#each plan.update as u (u.student.pseudonymHmac)}
              <li class="flex flex-wrap gap-x-2"><span>{formatStudentName(u.student.studentName)}</span><span class="text-muted">{[u.changes.mebisId && `Mebis ${u.changes.mebisId}`, u.changes.artemisId && `Artemis ${u.changes.artemisId}`, u.changes.email].filter(Boolean).join(" · ")}</span></li>
            {/each}
          </ul>
        {/if}
        {#if mismatches.missing.length}
          <p class="m-0">{$t("lms.students.import.missing", { count: mismatches.missing.length, names: names(mismatches.missing) })}</p>
        {/if}
        {#if mismatches.left.length}
          <p class="m-0">{$t("lms.students.import.left", { names: names(mismatches.left) })}</p>
        {/if}
        {#if plan.ambiguous.length}
          <p class="m-0">{$t("lms.students.import.ambiguous")}</p>
          <ul class="m-0 flex list-none flex-col gap-2 p-0">
            {#each plan.ambiguous as a, i (i)}
              <li class="flex min-w-0 flex-wrap items-center gap-2">
                <span class="min-w-0">{formatStudentName(a.contact.name)}{a.contact.email ? ` (${a.contact.email})` : ""}</span>
                <Select size="sm" class="min-w-0" bind:value={picks[i]} invalid={!picks[i]} disabled={saving} aria-label={$t("lms.students.import.ambiguousPick", { name: formatStudentName(a.contact.name) })}>
                  <option value="" disabled>{$t("lms.students.import.ambiguousChoose")}</option>
                  {#each a.students as s (s.pseudonymHmac)}
                    <option value={s.pseudonymHmac} disabled={picks.some((p, j) => j !== i && p === s.pseudonymHmac)}>{candidateLabel(s)}</option>
                  {/each}
                  <option value={NEW_STUDENT}>{$t("lms.students.import.ambiguousNew")}</option>
                </Select>
              </li>
            {/each}
          </ul>
        {/if}
        <p class="m-0 text-muted">{$t("courses.import.storedNote")}</p>
      </div>
    {/if}
    {#if error}<p bind:this={errorLine} tabindex="-1" class="m-0 text-sm text-danger-fg focus-landing" role="alert">{error}</p>{/if}
    {#if pending && !onClose}
      <div class="flex flex-wrap gap-2">
        {@render buttons("sm")}
        <Button size="sm" variant="text" severity="secondary" disabled={saving} onClick={dropPreview}>{$t("common.cancel")}</Button>
      </div>
    {/if}
  </div>
{/snippet}

{#if onClose}
  <!-- The first field is a hidden file input, so the dialog itself takes the focus. -->
  <Modal open title={$t("lms.students.import.title")} focusField={false} closing={saving} onClose={requestClose}>
    {@render body()}
    {#snippet footer()}
      <Button variant="text" severity="secondary" disabled={saving} onClick={requestClose}>{$t("common.cancel")}</Button>
      {@render buttons("md")}
    {/snippet}
  </Modal>
  <ConfirmDialog
    open={dirtyClose.confirming}
    title={$t("lms.students.import.discardTitle")}
    message={$t("lms.students.import.discardMessage")}
    confirmText={$t("lms.students.import.discard")}
    cancelText={$t("lms.students.import.keepEditing")}
    severity="danger"
    onConfirm={dirtyClose.force}
    onCancel={dirtyClose.cancel}
  />
{:else}
  <div bind:this={inlineRoot}>{@render body()}</div>
{/if}
