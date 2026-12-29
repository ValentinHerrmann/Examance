<script lang="ts">
  /** Settings "Student data" (GDPR Art. 15 and 17): loads every stored student and exports or erases one; each outcome shows in this card. */
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import type { StudentRecord } from "#lib/db/schema";
  import { eraseStudent } from "#lib/gdpr/erasure";
  import { exportStudentData, toDownloadableJson } from "#lib/gdpr/subjectAccess";
  import { translate } from "#lib/i18n";
  import { examRepository } from "#lib/repositories/examRepository";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { askConfirm } from "#lib/stores/appDialogs";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { downloadBlob } from "#lib/utils/download";
  import { errorText } from "#lib/utils/errorText";
  import type { Notice } from "./CardNotice.svelte";
  import GdprErasureTable from "./GdprErasureTable.svelte";

  let students: StudentRecord[] = $state.raw([]);
  let exams: { id: string; title: string }[] = $state.raw([]);
  let loadError = $state("");
  let isErasing = $state(false);
  let notice = $state.raw<Notice | null>(null);
  useTopicPanel({ onLeave: () => (notice = null) });

  onMount(async () => {
    await awaitSessionReady();
    const key = get(sessionStore).sessionKey;
    try {
      students = await studentRepository.getAll(key);
      exams = (await examRepository.getAll(key)).map((e) => ({ id: e.id, title: e.title || e.id }));
    } catch (err) {
      // The table must not claim "no students stored" for a failed read.
      students = [];
      loadError = translate("admin.gdprErasureTable.loadFailed", { message: errorText(err) });
    }
  });

  /** GDPR Art. 15: hand the data subject a readable copy of their own data. */
  async function exportStudent(student: StudentRecord) {
    notice = null;
    try {
      const data = await exportStudentData(student);
      downloadBlob(toDownloadableJson(data), `auskunft-${data.pseudonymHmac.slice(0, 8)}.json`);
      notice = { severity: "success", text: translate("settings.status.exportDownloaded") };
    } catch (err) {
      notice = { severity: "danger", text: (err as Error | undefined)?.message || translate("settings.status.exportFailed") };
    }
  }

  async function erase(student: StudentRecord) {
    if (!(await askConfirm(translate("settings.alerts.eraseStudentConfirm"), { severity: "danger" }))) return;
    isErasing = true;
    notice = null;
    try {
      const result = await eraseStudent(student);
      students = students.filter((s) => s !== student);
      const id = result.pseudonymHmac.slice(0, 8);
      notice =
        result.status === "pending"
          ? { severity: "info", text: translate("settings.status.studentErasurePending", { id }) }
          : { severity: "success", text: translate("settings.status.studentErased", { id }) };
    } catch (err) {
      notice = { severity: "danger", text: translate("settings.alerts.eraseFailed", { message: errorText(err) }) };
    } finally {
      isErasing = false;
    }
  }
</script>

<div id="gdpr" class="scroll-mt-16 lg:scroll-mt-4">
  <GdprErasureTable {students} {exams} {loadError} {isErasing} bind:notice onErase={erase} onExport={exportStudent} />
</div>
