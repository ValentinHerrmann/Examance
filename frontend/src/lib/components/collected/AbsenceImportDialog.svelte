<script lang="ts">
  /** Absences for a collected grade from the school's absence report (issue #443): only part dates and their lessons before are kept, never reasons, kinds or other students; the preview shows counts only. */
  import { faCheck } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Modal } from "#lib/components/ui";
  import ClassListFile from "#lib/components/lms/ClassListFile.svelte";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord } from "#lib/db/schema";
  import { parseAbsenceReport, planAbsences, type AbsencePlan } from "#lib/gradebook/absenceImport";
  import type { MarkWriter, Undo } from "#lib/gradebook/markWriter.svelte";

  interface Props {
    item: GradeItemRecord;
    members: readonly CourseMember[];
    writer: MarkWriter;
    onSaved: (undo: Undo | null, message: string) => void;
  }

  let { item, members, writer, onSaved }: Props = $props();

  let isOpen = $state(false);
  let plan = $state.raw<AbsencePlan | null>(null);
  let readError = $state("");
  let saving = $state(false);

  let config = $derived(item.collected!);
  let students = $derived(plan ? [...plan.dates.values()].filter((d) => d.length).length : 0);

  export function open() {
    plan = null;
    readError = "";
    isOpen = true;
  }

  function received(text: string) {
    const rows = parseAbsenceReport(text);
    if (!rows) {
      readError = $t("collected.importAbsences.notReport");
      return;
    }
    readError = "";
    plan = planAbsences(rows, members, config);
  }

  async function apply() {
    if (!plan) return;
    saving = true;
    const changes = new Map([...plan.dates].filter(([, dates]) => dates.length).map(([sid, dates]) => [sid, { addAbsences: dates }]));
    const undo = await writer.collected(item, changes);
    saving = false;
    isOpen = false;
    onSaved(undo, $t("collected.importAbsences.saved"));
  }
</script>

{#if isOpen}
  <Modal open title={$t("collected.importAbsences.title")} size="medium" onClose={() => !saving && (isOpen = false)}>
    <div class="flex flex-col gap-4">
      <p class="m-0 text-sm text-muted">{$t("collected.importAbsences.intro")}</p>
      {#if !config.parts.length}
        <p class="m-0 text-sm text-warning-fg">{$t("collected.importAbsences.needParts")}</p>
      {:else if !plan}
        <ClassListFile onText={received} texts={{ fileHint: $t("collected.importAbsences.fileHint") }} />
        {#if readError}<p class="m-0 text-sm text-danger-fg" role="alert">{readError}</p>{/if}
      {:else}
        <p class="m-0">{$t("collected.importAbsences.summary", { matched: plan.matched, unmatched: plan.unmatched })}</p>
        {#if students}
          <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {#each config.parts as part (part.id)}
              {@const n = plan.perPart.get(part.id)}
              {#if n && (n.quizDay || n.before)}<li>{$t("collected.importAbsences.perPart", { part: part.title, quizDay: n.quizDay, before: n.before })}</li>{/if}
            {/each}
          </ul>
        {:else}
          <p class="m-0 text-sm text-muted">{$t("collected.importAbsences.nothing")}</p>
        {/if}
        <div class="flex flex-wrap justify-end gap-2">
          <Button variant="text" severity="secondary" disabled={saving} onClick={() => (plan = null)}>{$t("gradebook.import.back")}</Button>
          <Button icon={faCheck} loading={saving} disabled={saving || !students} onClick={apply}>{$t("collected.importAbsences.apply", { count: students })}</Button>
        </div>
      {/if}
    </div>
  </Modal>
{/if}
