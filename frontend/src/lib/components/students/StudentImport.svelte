<script lang="ts">
  import { failureText } from "#lib/utils/errorText";
  import { faCheck, faFileCsv, faPaste } from "@fortawesome/free-solid-svg-icons";
  /** Imports a class list into the exam's students (issue #209): a Mebis CSV, a pasted or typed list, or an Artemis course. Shows what changes before anything is written. */
  import { t } from "#lib/i18n";
  import { Button, Card, TabPanel, Tabs, actionIcons } from "#lib/components/ui";
  import ArtemisConnect from "#lib/components/lms/ArtemisConnect.svelte";
  import ClassListFile from "#lib/components/lms/ClassListFile.svelte";
  import type { ArtemisStudent } from "#lib/api/integrations";
  import type { StudentRecord } from "#lib/db/schema";
  import type { Contact } from "#lib/lms/contacts";
  import { planImport, type ImportPlan } from "#lib/students/classList";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    students: readonly StudentRecord[];
    /** The import was written; the page reloads its students. */
    onImported: () => void;
    /** Writes the plan (into a course, issue #374: exams take their students from a course). */
    apply: (plan: ImportPlan) => Promise<void>;
    intro: string;
    storedNote: string;
  }

  let { students, onImported, apply: applyPlan, intro, storedNote }: Props = $props();
  const panelId = $props.id();

  let pending = $state.raw<{ plan: ImportPlan; source: string } | null>(null);
  let source = $state<"file" | "paste" | "artemis">("file");
  let sources = $derived([
    { id: "file", label: $t("lms.students.import.sourceFile"), icon: faFileCsv },
    { id: "paste", label: $t("lms.students.import.sourcePaste"), icon: faPaste },
    { id: "artemis", label: $t("lms.students.import.sourceArtemis"), icon: actionIcons.download },
  ]);
  let saving = $state(false);
  let error = $state("");

  function received(contacts: Contact[], source: string) {
    error = "";
    pending = { plan: planImport(students, contacts), source };
  }

  const fromArtemis = (list: ArtemisStudent[]) => received(list.map((s) => ({ name: s.name, id: String(s.id), email: s.email, login: s.login, source: "artemis" as const })), "Artemis");

  async function apply() {
    if (!pending) return;
    saving = true;
    error = "";
    try {
      await applyPlan(pending.plan);
      pending = null;
      onImported();
    } catch (err) {
      error = failureText($t("lms.students.import.failed"), err);
    } finally {
      saving = false;
    }
  }
</script>

<Card variant="bordered" title={$t("lms.students.import.title")}>
  <div class="flex min-w-0 flex-col gap-4">
    <p class="m-0 text-sm text-muted">{intro}</p>
    <!-- Three ways to the same result: one choice, one panel (issue #212). -->
    <Tabs compact items={sources} value={source} label={$t("lms.students.import.title")} {panelId} onChange={(id) => (source = id as typeof source)} />
    <TabPanel id={panelId} value={source}>
      {#if source === "file"}
        <ClassListFile disabled={saving} onContacts={received} />
      {:else if source === "paste"}
        <ClassListFile mode="paste" disabled={saving} onContacts={received} />
      {:else}
        <!-- Reading a class list from Artemis needs no delivery switch (issue #443). -->
        <ArtemisConnect disabled={saving} onLoaded={fromArtemis} />
      {/if}
    </TabPanel>

    {#if pending}
      {@const plan = pending.plan}
      <div class="flex flex-col gap-2 rounded-md border border-line p-3 text-sm" aria-live="polite">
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
        <p class="m-0 text-muted">{storedNote}</p>
        <div class="flex flex-wrap gap-2">
          <Button size="sm" icon={faCheck} loading={saving} disabled={saving || !(plan.add.length + plan.update.length)} onClick={apply}>{$t("lms.students.import.apply")}</Button>
          <Button size="sm" variant="text" severity="secondary" disabled={saving} onClick={() => (pending = null)}>{$t("common.cancel")}</Button>
        </div>
      </div>
    {/if}
    {#if error}<p class="m-0 text-sm text-danger-fg" role="alert">{error}</p>{/if}
  </div>
</Card>
