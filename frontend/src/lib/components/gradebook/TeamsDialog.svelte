<script lang="ts">
  /** The groups of one criterion-sheet use, edited from its grading screen (issue #387); *onSave* writes them to every column of the use. */
  import { untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Button, Modal } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeTeam } from "#lib/db/schema";
  import TeamEditor from "./TeamEditor.svelte";

  interface Props {
    teams: readonly GradeTeam[];
    members: readonly CourseMember[];
    onSave: (teams: GradeTeam[]) => Promise<void>;
    /** Names the exported team file. */
    exportName?: string;
    onClose: () => void;
  }

  let { teams, members, onSave, onClose, exportName = "" }: Props = $props();

  let draft = $state.raw<GradeTeam[]>(untrack(() => $state.snapshot(teams) as GradeTeam[]));
  let busy = $state(false);
  let error = $state("");

  async function save() {
    busy = true;
    error = "";
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open title={$t("gradebook.teams.editTitle")} size="medium" {onClose} {error}>
  <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.teams.sheetHint")}</p>
  <TeamEditor teams={draft} {members} {exportName} onChange={(next) => (draft = next)} />
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={busy} onClick={save}>{$t("common.save")}</Button>
  {/snippet}
</Modal>
