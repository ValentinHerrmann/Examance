import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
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
