import { get } from "svelte/store";
import { errorMessage } from "#lib/utils/errorText";
import { clearAllTables } from "#lib/db/db";
import { localOnlyCount } from "#lib/db/workspace";
import { projectStore } from "#lib/stores/project";
import { sessionStore } from "#lib/stores/session";
import { askAboutConflicts } from "#lib/stores/conflictPrompt";
import { showArchiveReport } from "#lib/stores/archiveReport";
import { askConfirm, askText, tellUser } from "#lib/stores/appDialogs";
import { collectHttpErrors, describeHttpErrors } from "#lib/stores/httpErrorStore";
import { bump, newReport, type ArchiveReport, type ReportKind } from "#lib/archive/report";
import { packProject, type PackOptions } from "#lib/archive/packer";
import { applyArchive, decryptArchive, type ImportResult } from "#lib/archive/unpacker";
import { isZip, readZipExport } from "#lib/archive/zipImport";
import { inferLatexTitles } from "#lib/archive/latexTitles";
import {
  applyResolutions,
  detectConflicts,
  type ArchiveConflict,
  type ConflictKind,
  type DecisionMap,
} from "#lib/archive/conflicts";
import { translate } from "#lib/i18n";
import { EXAM_ARCHIVE_EXT, WORKSPACE_ARCHIVE_EXT, type ArchivePayload } from "#lib/archive/format";
import { downloadBlob } from "#lib/utils/download";

type ConflictResolver = (conflicts: ArchiveConflict[], identicalCount: number) => Promise<DecisionMap>;

const KIND_TO_REPORT: Record<ConflictKind, ReportKind> = {
  exam: "exams",
  exercise: "exercises",
  mcGroup: "mcGroups",
  student: "students",
  submission: "submissions",
};

/**
 * Imports an encrypted archive, merging with the workspace: decrypt (touches nothing), ask about every collision, then write
 * under the live session key. Every outcome goes into the returned report; no request raises the global HTTP error modal.
 * @throws on rejected password, locked session, or cancelled conflict dialog; nothing is written then.
 */
export async function openBgprojArchive(
  file: File,
  password: string,
  resolve: ConflictResolver = askAboutConflicts
): Promise<ImportResult> {
  const payload = await decryptArchive(new Uint8Array(await file.arrayBuffer()), password);
  return importPayload(payload, file.name, resolve);
}

/** Imports an exam or exercise-library ZIP export (no password: ZIP exports are plaintext). @throws like `openBgprojArchive`. */
export async function openZipExport(file: File, resolve: ConflictResolver = askAboutConflicts): Promise<ImportResult> {
  return importPayload(readZipExport(new Uint8Array(await file.arrayBuffer())), file.name, resolve);
}

async function importPayload(payload: ArchivePayload, filename: string, resolve: ConflictResolver): Promise<ImportResult> {
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error(translate("workspace.archive.lockedCannotImport"));

  const report = newReport("import", filename);
  // Before the conflict check, so an old archive of an unchanged exam still compares as identical.
  inferLatexTitles(payload);
  const { result, errors } = await collectHttpErrors(async () => {
    const scan = await detectConflicts(payload, key);
    const decisions = scan.conflicts.length > 0 ? await resolve(scan.conflicts, scan.identicalCount) : new Map();

    // Identical and kept records are counted here; copies and replacements where they are written, so each counts once.
    for (const r of scan.identical) bump(report, KIND_TO_REPORT[r.kind], "alreadyPresent");
    const { payload: resolved, idMap } = applyResolutions(payload, decisions, scan.identical);
    const decided = new Map<string, "copied" | "replaced">();
    for (const d of (decisions as DecisionMap).values()) {
      if (d.choice === "keep-existing") bump(report, KIND_TO_REPORT[d.kind], "keptExisting");
      if (d.choice === "import-as-copy") decided.set(idMap.get(d.id) ?? d.id, "copied");
      if (d.choice === "take-imported") decided.set(d.id, "replaced");
    }
    return applyArchive(resolved, undefined, { report, ownExamIds: scan.ownExamIds, decided });
  });
  report.problems.push(...describeHttpErrors(errors));
  return result;
}

/** The whole interactive import (password prompt for archives, import, report modal), shared by workspace menu, dashboard and exercise library. Takes `.examance`/`.examance-exam`/`.bgproj` archives and Examance ZIP exports. True when imported. */
export async function importArchiveInteractively(file: File): Promise<boolean> {
  let result: ImportResult;
  try {
    if (isZip(new Uint8Array(await file.slice(0, 4).arrayBuffer()))) {
      result = await openZipExport(file);
    } else {
      const password = await askText(translate("workspace.archive.promptImportPassword"), { type: "password" });
      if (!password) return false;
      result = await openBgprojArchive(file, password);
    }
  } catch (err: unknown) {
    await tellUser(translate("workspace.archive.importFailed", { message: errorMessage(err) }), { severity: "error" });
    return false;
  }
  await showArchiveReport(result.report);
  return true;
}

/** What an encrypted archive export packs; `name` (without extension) defaults to `examance-<date>`. */
export type ArchiveExportOptions = PackOptions & { name?: string };

/** Exports the workspace (or, with `examIds`, single exams) as an encrypted archive download. @throws Error if export fails. */
export async function exportBgprojArchive(password: string, opts: ArchiveExportOptions = {}): Promise<ArchiveReport> {
  const { name = `examance-${new Date().toISOString().slice(0, 10)}`, ...pack } = opts;
  const filename = `${name}${pack.includeExerciseCode === false ? "-results" : ""}${pack.examIds ? EXAM_ARCHIVE_EXT : WORKSPACE_ARCHIVE_EXT}`;
  const { result, errors } = await collectHttpErrors(() => packProject(password, undefined, pack));
  const { blob, report } = result;
  report.filename = filename;
  report.problems.push(...describeHttpErrors(errors));
  downloadBlob(blob, filename);
  return report;
}

/** Clears the entire local workspace (all tables, compiled PDFs, project state); ask `confirmWorkspaceClear()` first. @throws Error if clearing fails. */
export async function clearWorkspace(): Promise<void> {
  await clearAllTables();
  const { clearCompileCache } = await import("#lib/latex/compileCache");
  clearCompileCache();
  projectStore.clear();
}

/** Clear this browser's workspace, then sign out on the server too, so `/unlock` has no session to resume. */
export async function clearWorkspaceAndSignOut(): Promise<void> {
  await clearWorkspace();
  const { lockSession } = await import("#lib/db/hygiene");
  await lockSession();
}

/** The one confirm before `clearWorkspace()`: names the rows that exist only in this browser, which the clear destroys for good (issue #450). @throws when IndexedDB cannot be counted. */
export async function confirmWorkspaceClear(message = translate("workspace.archive.confirmClear")): Promise<boolean> {
  const count = await localOnlyCount();
  const warning = count > 0 ? `\n\n${translate("workspace.archive.confirmClearResults", { count })}` : "";
  return askConfirm(message + warning, { severity: "danger" });
}