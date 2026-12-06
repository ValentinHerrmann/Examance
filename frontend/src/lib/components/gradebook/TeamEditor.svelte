<script lang="ts">
  /** The one group editor of the gradebook (issues #375, #387): groups with a name and their members; a student is in at most one group, so ticking moves them. Groups also come from and go to Artemis team files. Used by the item settings, New grade with a criterion sheet and the sheet's grading screen. */
  import { get } from "svelte/store";
  import { faFileExport, faFileImport, faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Checkbox, ConfirmDialog, TextInput } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeTeam } from "#lib/db/schema";
  import { ArtemisTeamsError, artemisTeamsJson, matchArtemisTeams, parseArtemisTeams, type ArtemisTeamsMatch, type TeamStudent } from "#lib/gradebook/artemisTeams";
  import { saveArtemisLogins } from "#lib/gradebook/gradebookData";
  import { slug } from "#lib/export/zip";
  import { sessionStore } from "#lib/stores/session";
  import { downloadBlob } from "#lib/utils/download";
  import TeamImportPreview from "./TeamImportPreview.svelte";

  interface Props {
    teams: readonly GradeTeam[];
    members: readonly CourseMember[];
    onChange: (teams: GradeTeam[]) => void;
    /** Names the exported team file. */
    exportName?: string;
  }

  let { teams, members, onChange, exportName = "" }: Props = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let preview = $state.raw<ArtemisTeamsMatch | null>(null);
  let fileError = $state("");
  let missingLogins = $state(0);
  /** Logins learned by an import in this editor, before the members are loaded again. */
  let learned = $state.raw<ReadonlyMap<string, string>>(new Map());
  let students = $derived<TeamStudent[]>(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "", login: learned.get(m.student.id) ?? m.student.artemisLogin })));
  const nameOf = (id: string) => members.find((m) => m.student.id === id)?.student.studentName ?? "";

  async function picked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    fileError = "";
    try {
      preview = matchArtemisTeams(parseArtemisTeams(await file.text()), students, teams);
    } catch (err) {
      fileError = err instanceof ArtemisTeamsError ? $t(`gradebook.teams.artemis.problems.${err.code}`) : String(err);
    }
  }

  function applyImport() {
    if (!preview) return;
    const { teams: next, logins } = preview;
    preview = null;
    onChange(next);
    if (logins.size === 0) return;
    learned = new Map([...learned, ...logins]);
    saveArtemisLogins(members, logins, get(sessionStore).sessionKey).catch((err: unknown) => (fileError = err instanceof Error ? err.message : String(err)));
  }

  function download() {
    missingLogins = 0;
    const { json } = artemisTeamsJson(teams, students);
    downloadBlob(new Blob([json], { type: "application/json" }), `${slug(exportName || translate("gradebook.teams.title"))}-teams.json`);
  }

  function exportTeams() {
    const { missingLogins: missing } = artemisTeamsJson(teams, students);
    if (missing) missingLogins = missing;
    else download();
  }

  let ungrouped = $derived(members.filter((m) => !teams.some((team) => team.memberIds.includes(m.student.id))).length);

  function add() {
    const taken = new Set(teams.map((team) => team.name));
    let n = teams.length + 1;
    while (taken.has(translate("gradebook.teams.name", { n }))) n++;
    onChange([...teams, { id: crypto.randomUUID(), name: translate("gradebook.teams.name", { n }), memberIds: [] }]);
  }

  function toggle(teamId: string, studentId: string, on: boolean) {
    onChange(
      teams.map((team) => {
        const others = team.memberIds.filter((id) => id !== studentId);
        return { ...team, memberIds: team.id === teamId && on ? [...others, studentId] : others };
      })
    );
  }

  const rename = (teamId: string, name: string) => onChange(teams.map((team) => (team.id === teamId ? { ...team, name } : team)));
  const otherTeam = (teamId: string, studentId: string) => teams.find((team) => team.id !== teamId && team.memberIds.includes(studentId));
</script>

<div class="flex flex-col gap-3">
  {#if teams.length === 0}<p class="m-0 text-sm text-muted">{$t("gradebook.teams.none")}</p>{/if}
  {#each teams as team, i (team.id)}
    <section class="rounded-md border border-line p-3" aria-label={team.name}>
      <div class="mb-2 flex items-center gap-2">
        <TextInput value={team.name} size="sm" class="min-w-0 flex-1" aria-label={$t("gradebook.teams.nameLabel")} oninput={(e: Event) => rename(team.id, (e.currentTarget as HTMLInputElement).value)} onblur={() => !team.name.trim() && rename(team.id, translate("gradebook.teams.name", { n: i + 1 }))} />
        <span class="shrink-0 text-sm text-muted">{$t("gradebook.teams.count", { count: team.memberIds.length })}</span>
        <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={$t("gradebook.teams.remove")} onClick={() => onChange(teams.filter((x) => x.id !== team.id))} />
      </div>
      <div class="grid grid-cols-1 gap-1 @md:grid-cols-2">
        {#each members as m (m.student.id)}
          {@const other = otherTeam(team.id, m.student.id)}
          <Checkbox checked={team.memberIds.includes(m.student.id)} label={other ? `${m.student.studentName ?? ""} · ${other.name}` : (m.student.studentName ?? "")} class={other ? "text-muted" : ""} onChange={(on) => toggle(team.id, m.student.id, on)} />
        {/each}
      </div>
    </section>
  {/each}
  <div class="flex flex-wrap items-center gap-3">
    <Button size="sm" variant="outlined" icon={faPlus} onClick={add}>{$t("gradebook.teams.add")}</Button>
    <Button size="sm" variant="text" icon={faFileImport} onClick={() => fileInput?.click()}>{$t("gradebook.teams.artemis.import")}</Button>
    {#if teams.length}<Button size="sm" variant="text" icon={faFileExport} onClick={exportTeams}>{$t("gradebook.teams.artemis.export")}</Button>{/if}
    {#if teams.length}<span class="text-sm text-muted">{$t("gradebook.teams.ungrouped", { count: ungrouped })}</span>{/if}
    <input bind:this={fileInput} type="file" accept=".json,application/json" class="hidden" onchange={picked} />
  </div>
  {#if fileError}<p class="m-0 text-sm text-danger-fg" role="alert">{fileError}</p>{/if}
</div>

{#if preview}
  <TeamImportPreview match={preview} {nameOf} onApply={applyImport} onClose={() => (preview = null)} />
{/if}

<ConfirmDialog
  open={missingLogins > 0}
  title={$t("gradebook.teams.artemis.export")}
  message={$t("gradebook.teams.artemis.missingLogins", { count: missingLogins })}
  confirmText={$t("gradebook.teams.artemis.exportAnyway")}
  cancelText={$t("common.cancel")}
  onConfirm={download}
  onCancel={() => (missingLogins = 0)}
/>
