<script lang="ts">
  /** Downloads groups as an Artemis team file (issue #387); asks first when students have no stored Artemis login, and audit-logs the export under *courseId*. Call `run()` from a button or menu. */
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { ConfirmDialog } from "#lib/components/ui";
  import type { GradeTeam } from "#lib/db/schema";
  import { artemisTeamsJson, type TeamStudent } from "#lib/gradebook/artemisTeams";
  import { slug } from "#lib/export/zip";
  import { downloadBlob } from "#lib/utils/download";
  import { logExportAction } from "#lib/gdpr/exportAudit";
  import { sessionStore } from "#lib/stores/session";

  interface Props {
    teams: readonly GradeTeam[];
    students: readonly TeamStudent[];
    /** Names the file. */
    name?: string;
    /** The course the groups belong to; the audit entry's target. */
    courseId?: string;
  }

  let { teams, students, name = "", courseId = "" }: Props = $props();
  let missing = $state(0);

  async function download() {
    missing = 0;
    const { json } = artemisTeamsJson(teams.filter((team) => team.memberIds.length), students);
    if (courseId) await logExportAction(courseId, "JSON", get(sessionStore).sessionKey, "Artemis team export");
    downloadBlob(new Blob([json], { type: "application/json" }), `${slug(name || translate("gradebook.teams.title"))}-teams.json`);
  }

  export function run() {
    const { missingLogins } = artemisTeamsJson(teams.filter((team) => team.memberIds.length), students);
    if (missingLogins) missing = missingLogins;
    else void download();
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
