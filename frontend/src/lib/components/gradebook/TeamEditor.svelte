<script lang="ts">
  /** The one group editor of the gradebook (issues #375, #387): groups with a name and their members; a student is in at most one group, so ticking moves them. Used by the item settings, New grade with a criterion sheet and the sheet's grading screen. */
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Checkbox, TextInput } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeTeam } from "#lib/db/schema";

  interface Props {
    teams: readonly GradeTeam[];
    members: readonly CourseMember[];
    onChange: (teams: GradeTeam[]) => void;
  }

  let { teams, members, onChange }: Props = $props();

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
    {#if teams.length}<span class="text-sm text-muted">{$t("gradebook.teams.ungrouped", { count: ungrouped })}</span>{/if}
  </div>
</div>
