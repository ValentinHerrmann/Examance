<script lang="ts">
  /** What an Artemis team file gives before it replaces the groups (issue #387): each group with its matched students, rows not found or not clear, and students left without a group. */
  import { t } from "#lib/i18n";
  import { Alert, Button, Modal } from "#lib/components/ui";
  import type { ArtemisTeamRow, ArtemisTeamsMatch } from "#lib/gradebook/artemisTeams";

  interface Props {
    match: ArtemisTeamsMatch;
    nameOf: (studentId: string) => string;
    onApply: () => void;
    onClose: () => void;
  }

  let { match, nameOf, onApply, onClose }: Props = $props();

  const rowName = (r: ArtemisTeamRow) => [`${r.lastName}, ${r.firstName}`, r.username && `(${r.username})`, `· ${r.teamName}`].filter(Boolean).join(" ");
</script>

<Modal open title={$t("gradebook.teams.artemis.previewTitle")} size="medium" {onClose}>
  <div class="flex flex-col gap-3">
    <p class="m-0 text-sm text-muted">{$t("gradebook.teams.artemis.previewHint", { count: match.teams.length })}</p>
    <ul class="m-0 grid list-none grid-cols-1 gap-2 p-0 @md:grid-cols-2">
      {#each match.teams as team (team.id)}
        <li class="rounded-md border border-line p-2">
          <div class="text-sm font-semibold">{team.name}</div>
          <div class="text-sm text-muted">{team.memberIds.map(nameOf).join(", ") || "–"}</div>
        </li>
      {/each}
    </ul>
    {#if match.unmatched.length || match.ambiguous.length}
      <Alert severity="warning" title={$t("gradebook.teams.artemis.notFound", { count: match.unmatched.length + match.ambiguous.length })}>
        <ul class="m-0 ps-4 text-sm">
          {#each match.unmatched as row, i (i)}<li>{rowName(row)}</li>{/each}
          {#each match.ambiguous as row, i (i)}<li>{rowName(row)} – {$t("gradebook.teams.artemis.ambiguous")}</li>{/each}
        </ul>
      </Alert>
    {/if}
    {#if match.ungrouped.length}
      <p class="m-0 text-sm text-muted">{$t("gradebook.teams.artemis.ungrouped", { count: match.ungrouped.length })} {match.ungrouped.map((s) => s.name).join(", ")}</p>
    {/if}
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" onClick={onClose}>{$t("common.cancel")}</Button>
    <Button onClick={onApply}>{$t("gradebook.teams.artemis.apply")}</Button>
  {/snippet}
</Modal>
