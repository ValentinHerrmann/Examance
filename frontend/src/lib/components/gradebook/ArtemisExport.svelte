<script lang="ts">
  /** Downloads groups as an Artemis team file (issue #387); asks first when students have no stored Artemis login. Call `run()` from a button or menu. */
  import { t, translate } from "#lib/i18n";
  import { ConfirmDialog } from "#lib/components/ui";
  import type { GradeTeam } from "#lib/db/schema";
  import { artemisTeamsJson, type TeamStudent } from "#lib/gradebook/artemisTeams";
  import { slug } from "#lib/export/zip";
  import { downloadBlob } from "#lib/utils/download";

  interface Props {
    teams: readonly GradeTeam[];
    students: readonly TeamStudent[];
    /** Names the file. */
    name?: string;
  }

  let { teams, students, name = "" }: Props = $props();
  let missing = $state(0);

  function download() {
    missing = 0;
    const { json } = artemisTeamsJson(teams.filter((team) => team.memberIds.length), students);
    downloadBlob(new Blob([json], { type: "application/json" }), `${slug(name || translate("gradebook.teams.title"))}-teams.json`);
  }

  export function run() {
    const { missingLogins } = artemisTeamsJson(teams.filter((team) => team.memberIds.length), students);
    if (missingLogins) missing = missingLogins;
    else download();
  }
</script>

<ConfirmDialog
  open={missing > 0}
  title={$t("gradebook.teams.artemis.export")}
  message={$t("gradebook.teams.artemis.missingLogins", { count: missing })}
  confirmText={$t("gradebook.teams.artemis.exportAnyway")}
  cancelText={$t("common.cancel")}
  onConfirm={download}
  onCancel={() => (missing = 0)}
/>
