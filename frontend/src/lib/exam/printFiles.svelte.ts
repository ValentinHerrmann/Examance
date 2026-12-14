import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
import { downloadBlob } from "#lib/utils/download";
import { translate } from "#lib/i18n";
import { slug } from "#lib/export/zip";
import { bookletTestSheet } from "#lib/qr/booklet";
import type { PrintJobId } from "#lib/exam/examChecks";

/** A file the Print step made and keeps for its download. */
export type SavedFile = { bytes: Uint8Array; fileName: string; type: string };
/** A made print PDF; `key` says which content and print settings it was made for, `url` is its preview object URL. */
export type MadeFile = { url: string; bytes: Uint8Array; fileName: string; key: string; download?: SavedFile };
export type ExtraSheet = { url: string; bytes: Uint8Array; key: string };

/** The Print step's made files and their preview object URLs: every replaced or dropped URL is revoked, `dispose()` releases the rest. */
export function createPrintFiles() {
  let jobPdf = $state.raw<Partial<Record<PrintJobId, MadeFile>>>({});
  let extra = $state.raw<ExtraSheet | null>(null);

  return {
    get jobPdf() {
      return jobPdf;
    },
    get extra() {
      return extra;
    },
    keep(job: PrintJobId, pdf: Uint8Array, fileName: string, key: string, download?: SavedFile) {
      const old = jobPdf[job];
      if (old) URL.revokeObjectURL(old.url);
      jobPdf = { ...jobPdf, [job]: { url: pdfBytesToUrl(pdf), bytes: pdf, fileName, key, download } };
    },
    keepExtra(pdf: Uint8Array, key: string) {
      if (extra) URL.revokeObjectURL(extra.url);
      extra = { url: pdfBytesToUrl(pdf), bytes: pdf, key };
    },
    dispose() {
      for (const made of Object.values(jobPdf)) if (made) URL.revokeObjectURL(made.url);
      if (extra) URL.revokeObjectURL(extra.url);
    },
  };
}

/** The two-sided A3 sheet that shows how far off-centre the printer prints (`bookletTestSheet`). */
export async function downloadBookletTestSheet(): Promise<void> {
  const pdf = await bookletTestSheet({
    title: translate("exam.print.booklet.testTitle"),
    steps: [translate("exam.print.booklet.testStep1"), translate("exam.print.booklet.testStep2"), translate("exam.print.booklet.testStep3")],
    front: translate("exam.print.booklet.testFront"),
    back: translate("exam.print.booklet.testBack"),
  });
  downloadBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), `${slug(translate("exam.print.booklet.testTitle"))}.pdf`);
}
