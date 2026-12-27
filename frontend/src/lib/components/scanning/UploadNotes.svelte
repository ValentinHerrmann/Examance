<script lang="ts">
  /** The last upload's notes (every page was kept, issue #220): files and pages it could not read, pages it could not place, scans with tilted pages and extra paper; missing and inferred pages link to "Arrange pages" (issue #381), tilted pages to the straighten dialog; the scan report downloads where every page went. */
  import { t, translate } from "#lib/i18n";
  import { Alert, Button } from "#lib/components/ui";
  import type { IngestWarning } from "#lib/scan/ingestTypes";

  interface Props {
    warnings: readonly IngestWarning[];
    onRearrange: (id: string, label: string) => void;
    onStraighten: (id: string, label: string) => void;
    /** Downloads the last upload's scan report; absent when there was no upload. */
    onDownloadReport?: () => void;
  }

  let { warnings, onRearrange, onStraighten, onDownloadReport }: Props = $props();

  function pageNote(w: IngestWarning): string | null {
    if (w.kind === "missingPages") return translate("scanning.pageNotes.missing", { student: w.student, pages: w.pages.join(", ") });
    if (w.kind === "foreignPage") return translate("scanning.pageNotes.foreign", { fileName: w.fileName });
    if (w.kind === "unknownId") return translate("scanning.pageNotes.unknownId", { fileName: w.fileName, id: w.id });
    if (w.kind === "sharedId") return translate("scanning.pageNotes.sharedId", { fileName: w.fileName, id: w.id });
    if (w.kind === "inferredPages") return translate("scanning.pageNotes.inferred", { student: w.student, pages: w.pages.join(", ") });
    if (w.kind === "unprintedPages") return translate("scanning.pageNotes.unprinted", { student: w.student, pages: w.pages.join(", ") });
    if (w.kind === "repeatedPages") return translate(w.graded ? "scanning.pageNotes.repeatedGraded" : "scanning.pageNotes.repeated", { student: w.student, pages: w.pages.join(", ") });
    if (w.kind === "studentUnreadable") return translate("scanning.pageNotes.studentUnreadable", { student: w.student });
    if (w.kind === "versionMismatch") return translate("versions.scan.mismatch", { student: w.student, scanned: w.scanned, planned: w.planned });
    if (w.kind === "mixedVersions") return translate("versions.scan.mixed", { student: w.student, kept: w.kept, other: w.other });
    return null;
  }

  let pageNotes = $derived.by(() => {
    const notes = warnings.flatMap((w) => {
      const text = pageNote(w);
      const arrange = w.kind === "missingPages" || w.kind === "inferredPages" || w.kind === "unprintedPages";
      return text === null ? [] : [{ key: `${text}\u0000${arrange ? w.submissionId : ""}`, text, rearrange: arrange ? { id: w.submissionId, label: w.student } : undefined }];
    });
    // Same text for two students (same name) keeps both, each with its own "Arrange pages" link.
    return notes.filter((n, i) => notes.findIndex((m) => m.key === n.key) === i);
  });
  /** Files and pages the upload could not read (issue #462): never only in the console. */
  function failureNote(w: IngestWarning): string | null {
    if (w.kind === "pdfUnreadable" || w.kind === "unsupportedFile" || w.kind === "omrFailed") return translate(`scanning.readFailures.${w.kind}`, { fileName: w.fileName });
    if (w.kind === "pageUnread") return translate(w.kept ? "scanning.readFailures.pageUnread" : "scanning.readFailures.pageLost", { fileName: w.fileName, page: w.page });
    return null;
  }

  let failureNotes = $derived([...new Set(warnings.flatMap((w) => failureNote(w) ?? []))]);
  let tiltNotes = $derived(warnings.flatMap((w) => (w.kind === "tiltedPages" ? [{ id: w.submissionId, label: w.student, count: w.count }] : [])));
  /** Loose or twice-scanned pages kept after the exam's pages: expected with extra paper (issue #228), so a note, not a warning. */
  let paperNotes = $derived(warnings.flatMap((w) => (w.kind === "extraPages" ? [translate("scanning.pageNotes.extra", { student: w.student, count: w.count })] : [])));
</script>

{#if failureNotes.length}
  <Alert severity="danger" class="my-2 xl:my-4" title={$t("scanning.readFailures.title")}>
    <ul class="m-0 ps-5">{#each failureNotes as note (note)}<li>{note}</li>{/each}</ul>
  </Alert>
{/if}
{#if tiltNotes.length}
  <Alert severity="info" class="my-2 xl:my-4" title={$t("scanning.straighten.noteTitle")}>
    <ul class="m-0 ps-5">
      {#each tiltNotes as note (note.id)}
        <li>
          {$t("scanning.straighten.note", { student: note.label, count: note.count })}
          <Button variant="text" size="sm" onClick={() => onStraighten(note.id, note.label)}>{$t("scanning.straighten.noteLink")}</Button>
        </li>
      {/each}
    </ul>
  </Alert>
{/if}
{#if pageNotes.length}
  <Alert severity="warning" class="my-2 xl:my-4" title={$t("scanning.pageNotes.title")}>
    <ul class="m-0 ps-5">
      {#each pageNotes as note (note.key)}
        <li>
          {note.text}
          {#if note.rearrange}
            {@const target = note.rearrange}
            <Button variant="text" size="sm" onClick={() => onRearrange(target.id, target.label)}>{$t("scanning.pageNotes.rearrangeLink")}</Button>
          {/if}
        </li>
      {/each}
    </ul>
  </Alert>
{/if}
{#if paperNotes.length}
  <Alert severity="info" class="my-2 xl:my-4" title={$t("scanning.pageNotes.paperTitle")}>
    <ul class="m-0 ps-5">{#each paperNotes as note (note)}<li>{note}</li>{/each}</ul>
  </Alert>
{/if}
{#if onDownloadReport}
  <p class="my-2 flex flex-wrap items-center gap-2 text-sm text-muted">
    <Button variant="text" size="sm" onClick={onDownloadReport}>{$t("scanning.report.download")}</Button>
    <span>{$t("scanning.report.hint")}</span>
  </p>
{/if}
