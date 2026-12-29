<script lang="ts">
  import { untrack } from "svelte";
  import { faLock, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { moduleOn } from "#lib/modules/modules";
  import { Alert, Button, Card, Icon, OptionTile, actionIcons } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import type { ExamVersion } from "#lib/db/schema";
  import { runExamExport } from "#lib/export/examExport";
  import { examExportOptions, hasExportPart } from "#lib/export/examExportOptions";
  import { examFileBase, type ExamFileFields } from "#lib/export/fileName";
  import { loadReviewPrint } from "#lib/export/reviewPrintPrefs";
  import { runZipExport } from "#lib/export/runZipExport";
  import { exportBgprojArchive } from "#lib/services/archiveService";
  import { showArchiveReport } from "#lib/stores/archiveReport";
  import { errorText } from "#lib/utils/errorText";
  import BackupFields, { backupReady } from "./BackupFields.svelte";
  import ExportOptionList from "./ExportOptionList.svelte";
  import ExportProgressBar from "./ExportProgressBar.svelte";

  /** One exam's raw export as ZIP, with the optional re-importable backup next to it (issue #212); one instance per exam. */
  interface Props {
    examId: string;
    fileExam: ExamFileFields;
    versions: ExamVersion[];
    withheld: boolean;
    hasReviews: boolean | null;
  }

  let { examId, fileExam, versions, withheld, hasReviews }: Props = $props();

  let options = $derived(examExportOptions(withheld, $t, versions, $moduleOn("scans")));
  // Everything available starts ticked.
  let checked = $state<Record<string, boolean>>(untrack(() => Object.fromEntries(options.map((o) => [o.key, !o.disabled]))));
  let selected = $derived(new Set(options.filter((o) => !o.disabled && checked[o.key]).map((o) => o.key)));
  let review = $state(loadReviewPrint("export"));
  let backup = $state(false);
  let password = $state("");
  let passwordRepeat = $state("");
  let withoutCode = $state(false);
  let running = $state(false);
  let step = $state("");
  let fraction = $state<number | null>(null);
  let error = $state("");
  let warnings = $state<string[]>([]);
  /** Names of the files the last run downloaded. */
  let downloaded = $state<string[]>([]);
  let canDownload = $derived((hasExportPart(selected) || backup) && (!backup || backupReady(password, passwordRepeat)));

  async function download() {
    running = true;
    downloaded = [];
    error = "";
    warnings = [];
    try {
      if (hasExportPart(selected)) {
        const result = await runZipExport((sel, progress) => runExamExport(examId, sel, progress, review), selected, (s, d, total) => {
          step = s;
          fraction = total ? Math.min(1, (d ?? 0) / total) : null;
        });
        warnings = result.warnings;
        downloaded = [result.fileName];
      }
      if (backup) {
        step = translate("export.backup.encrypting");
        fraction = null;
        const report = await exportBgprojArchive(password, { examIds: [examId], name: examFileBase(fileExam), includeExerciseCode: !withoutCode });
        password = passwordRepeat = "";
        if (report.filename) downloaded = [...downloaded, report.filename];
        await showArchiveReport(report);
      }
    } catch (err) {
      error = errorText(err);
    } finally {
      running = false;
    }
  }
</script>

<Card title={$t("exam.archive.zipTitle")}>
  <div class="flex min-w-0 flex-col gap-3">
    <ExportOptionList {options} bind:checked bind:reviewPrint={review} {hasReviews} disabled={running} />
    <div class="border-t border-line pt-3">
      <OptionTile type="checkbox" compact checked={backup} disabled={running} icon={faLock} title={$t("exam.archive.backupOption")} text={$t("exam.archive.backupOptionText")} onToggle={(on) => (backup = on)}>
        {#snippet titleExtra()}<InfoTip text={$t("export.backup.intro")} />{/snippet}
      </OptionTile>
      {#if backup}<BackupFields class="mt-3" intro={false} bind:password bind:passwordRepeat bind:withoutCode disabled={running} />{/if}
    </div>
    <p class="m-0 flex flex-wrap items-center gap-1.5 text-sm text-warning-fg">
      <Icon icon={faTriangleExclamation} />{$t("exam.archive.zipNoticeShort")}
      <InfoTip text={$t("export.exam.notice")} />
    </p>
    <div>
      <Button icon={actionIcons.download} loading={running} disabled={!canDownload} onClick={download}>
        {hasExportPart(selected) || !backup ? $t("export.dialog.download") : $t("export.backup.download")}
      </Button>
    </div>
    {#if running}<ExportProgressBar {step} {fraction} />{/if}
    {#if error}<Alert severity="danger">{error}</Alert>{/if}
    {#if downloaded.length && !running}
      <Alert severity="success">{$t("exam.archive.downloaded", { names: downloaded.join(", ") })}</Alert>
    {/if}
    {#if warnings.length}
      <Alert severity="warning" title={$t("export.dialog.doneWithWarnings")}>
        <ul class="list-disc pl-5">{#each warnings as w}<li>{w}</li>{/each}</ul>
      </Alert>
    {/if}
  </div>
</Card>
