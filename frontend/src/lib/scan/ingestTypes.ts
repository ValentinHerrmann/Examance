import type { QrWorkerRequest, QrWorkerResponse } from "#lib/workers/qrWorker";
import type { OmrPageStats, OmrSettingsProfile } from "#lib/grading/omrSettings";
import type { OmrTemplateCandidate } from "#lib/grading/omrTemplateChoice";
import type { PdfPageRef } from "#lib/scan/pageGrouping";
import type { ScanReportRow } from "#lib/scan/scanReport";
import type { VersionedExam } from "#lib/scan/scanVersions";
import type {
  OmrExerciseAnswerKey,
  OmrExerciseResult,
  OmrTiltRequest,
  OmrTiltResponse,
  OmrWorkerRequest,
  OmrWorkerResponse,
} from "#lib/workers/omrWorker";

export type IngestProgress =
  | { phase: "analyzing"; progress: number }
  | { phase: "scanning"; progress: number; current: number; total: number; fileName: string }
  | { phase: "saving"; progress: number; current: number; total: number; pages: number };

/** Problems that skip a file or page without failing the upload (also logged to the console). */
export type IngestWarning =
  | { kind: "pdfUnreadable"; fileName: string; error: unknown }
  | { kind: "unsupportedFile"; fileName: string }
  | { kind: "omrFailed"; fileName: string; error: unknown }
  /** A page that could not be rendered or decoded: *kept* as its own unmatched scan (never glued to the previous student), or not storable at all. */
  | { kind: "pageUnread"; fileName: string; page: number; kept: boolean; error: unknown }
  /** A page code of another exam: the page went to its own unmatched booklet. */
  | { kind: "foreignPage"; fileName: string }
  /** A personalised page code whose sticker ID no student of the exam has, nor any sticker of this upload: the page went to an unmatched scan named by the ID. */
  | { kind: "unknownId"; fileName: string; id: string }
  /** A personalised page code whose sticker ID two students of the exam share: the page went to an unmatched scan named by the ID. */
  | { kind: "sharedId"; fileName: string; id: string }
  /** Back pages whose code was not read, placed after their sheet's front page: the teacher should check them in "Arrange pages". */
  | { kind: "inferredPages"; student: string; pages: number[]; submissionId: string }
  /** Pages whose page code names a number beyond the printed page codes: kept after the exam's pages, not read. */
  | { kind: "unprintedPages"; student: string; pages: number[]; submissionId: string }
  /** A student's scan lacks printed pages: placeholders stand in until they are scanned. */
  | { kind: "missingPages"; student: string; pages: number[]; submissionId: string }
  /** Pages of this upload look tilted (`TILT_NOTICE_DEG` or more): stored as scanned; the teacher may straighten them in `StraightenPagesDialog`. */
  | { kind: "tiltedPages"; student: string; count: number; submissionId: string }
  /** Pages without a readable page code (loose paper with a sticker, issue #228): kept after the exam's pages; a note, not a fault. */
  | { kind: "extraPages"; student: string; count: number }
  /** Printed pages this student's scan already holds (scanned again, or a second student whose sticker was not read): kept at the end, their MC answers not read (issue #283). */
  | { kind: "repeatedPages"; student: string; pages: number[]; graded: boolean }
  /** The exam's row for this student could not be decrypted: it is left as it is (never sealed over), the scan still joins. */
  | { kind: "studentUnreadable"; student: string }
  /** The scan names another version than the one planned for this student on the Students page; the scan wins (labels). */
  | { kind: "versionMismatch"; student: string; scanned: string; planned: string }
  /** This student's pages name two versions: the booklet keeps the first, the other pages are kept after its pages without MC reading. */
  | { kind: "mixedVersions"; student: string; kept: string; other: string };

export interface OmrSummary {
  alignmentFailures: number;
  /** Fewest fiducials found on any OMR page; null if no page was processed. */
  minFiducialsFound: number | null;
  missingCorners: string[];
}

export interface IngestResult {
  fileCount: number;
  pageCount: number;
  bookletCount: number;
  warnings: IngestWarning[];
  omr: OmrSummary;
  /** Where every scanned page went and why, in upload order (the scan page's "Scan report"); kept in this tab only. */
  report: ScanReportRow[];
}

export interface OmrContext {
  /** Pins newest first, then the current layout (`loadOmrTemplateCandidates`, issue #239); each page keeps the one that fits. */
  templates: OmrTemplateCandidate[];
  answerKeys: OmrExerciseAnswerKey[];
}

/** One OMR reading and the template it was read with. */
export interface OmrReading {
  result: OmrExerciseResult;
  pageStats: OmrPageStats;
  template?: Pick<OmrTemplateCandidate, "hash" | "pinnedAt">;
  /** The scanned page it was read from: only a page that takes its slot in the stored scan writes MC rows (issue #283). */
  pageRef: PdfPageRef;
}

export interface Dispatcher<Req, Res> {
  dispatch(request: Req): Promise<Res>;
}

export interface IngestDeps {
  examId: string;
  /** Read at each use, never cached: the key can change while a long upload runs. */
  getSessionKey: () => CryptoKey | null;
  qrPool: Dispatcher<QrWorkerRequest, QrWorkerResponse> | null;
  omrPool: Dispatcher<OmrWorkerRequest, OmrWorkerResponse | OmrTiltResponse> | null;
  /** Measures each page's tilt so tilted pages can be named after the upload (docs/dev/omr.md "Tilted pages"); absent measures nothing. Pages are never turned at upload. */
  tiltPool?: Dispatcher<OmrTiltRequest, OmrWorkerResponse | OmrTiltResponse> | null;
  /** Read per page with the booklet's version label (absent: no page code read, the default version): null while that version has no usable OMR template (it may finish loading mid-upload); a promise while another version's templates load. */
  getOmrContext: (versionLabel?: string) => OmrContext | null | Promise<OmrContext | null>;
  /** The exam's versions: a page code's label picks the booklet's version; absent reads every page as the default version. */
  exam?: VersionedExam;
  /** Snapshotted once into the run stamped on every score row (issue #32). */
  omrSettings: OmrSettingsProfile;
  monitor?: { checkMemoryHealth(): void };
  onProgress?: (progress: IngestProgress) => void;
  /** The exam prints page codes: a page whose code the full-page pass missed gets a closer look at the code's spot (issue #220). */
  pageCodes?: boolean;
}

/** Stops an upload before anything of the failing step is saved: *locked* (no session key to seal with), *qrFailed* (the QR reader failed on consecutive pages). */
export class IngestStopped extends Error {
  constructor(readonly reason: "locked" | "qrFailed") {
    super(`Scan upload stopped: ${reason}`);
    this.name = "IngestStopped";
  }
}
