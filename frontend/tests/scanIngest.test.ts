import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PDFDocument } from "pdf-lib";
import { ingestScans, isPdfFile } from "../src/lib/scan/ingest";
import { IngestStopped, type IngestDeps, type IngestProgress } from "../src/lib/scan/ingestTypes";
import { OmrAccumulator } from "../src/lib/scan/omrAccumulator";
import { studentToWrite } from "../src/lib/scan/saveBooklet";
import type { QrResult } from "../src/lib/scan/qrText";
import { BookletCollector, bookletLayout, classifyCodes, inferBackPage, onlyExtraPaper, stickerIds, type PdfPageRef } from "../src/lib/scan/pageGrouping";
import { examTag } from "../src/lib/exam/pageCodes";
import { tiltCountAfter } from "../src/lib/scan/bookletAssembly";
import { openScan } from "../src/lib/db/dbEncryption";
import { defaultOmrProfile } from "../src/lib/grading/omrSettings";
import type { StudentRecord } from "../src/lib/db/schema";
import type { OmrWorkerResponse } from "../src/lib/workers/omrWorker";

const { calls, saved } = vi.hoisted(() => ({
  calls: [] as string[],
  saved: {
    students: [] as any[],
    submissions: [] as any[],
    scores: [] as { examId: string; subId: string; scores: any[]; key: unknown }[],
  },
}));

// The real codecs (the scan is sealed bound to its submission, issue #178); only the saves are recorded.
vi.mock("../src/lib/db/dbEncryption", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/db/dbEncryption")>()),
  saveStudentEncrypted: vi.fn(async (student: any) => {
    calls.push(`student:${student.fallbackCode}`);
    saved.students.push(student);
  }),
  saveSubmissionEncrypted: vi.fn(async (sub: any) => {
    calls.push("submission");
    saved.submissions.push(sub);
  }),
}));

// The keyed pseudonym itself is covered in tests/crypto.test.ts; here it only has to reach both rows (issue #177).
vi.mock("../src/lib/services/pseudonymRekey", () => ({
  pseudonymFor: vi.fn(async (_examId: string, raw: string) => ({
    pseudonymHmac: `keyed:${raw}`,
    pseudonymVersion: 2,
    pseudonymRaw: raw,
    pseudonymBase: `base:${raw}`,
  })),
}));

// The exam's students before the scan (the Students page's class list); empty unless a test fills it.
const existingStudents = vi.hoisted(() => ({ rows: [] as any[] }));
vi.mock("../src/lib/repositories/studentRepository", () => ({
  studentRepository: { getByExamId: vi.fn(async () => existingStudents.rows) },
}));

vi.mock("../src/lib/repositories/scoreRepository", () => ({
  scoreRepository: {
    saveMany: vi.fn(async (examId: string, subId: string, scores: any[], key: unknown) => {
      calls.push(`scores:${scores.length}`);
      saved.scores.push({ examId, subId, scores, key });
    }),
  },
}));

// No earlier scans to fill: every coded upload starts a new submission.
vi.mock("../src/lib/repositories/submissionRepository", () => ({
  submissionRepository: { getByExamId: vi.fn(async () => []), getById: vi.fn(async () => null) },
}));

// The fake document reports the real page count of the uploaded bytes, so no rendering is needed.
vi.mock("../src/lib/pdf/pdfjs", async () => {
  const { PDFDocument: Doc } = await import("pdf-lib");
  const page = {
    // Like pdf.js's PageViewport: ingest converts the corner cover's pixels to PDF points.
    getViewport: () => ({ width: 2, height: 2, scale: 1, convertToPdfPoint: (x: number, y: number) => [x, 2 - y] }),
    render: () => ({ promise: Promise.resolve() }),
    cleanup: () => {},
  };
  const open = async (data: Uint8Array) => ({ numPages: (await Doc.load(data)).getPageCount(), getPage: async () => page });
  return {
    loadPdfjs: async () => ({ getDocument: ({ data }: { data: Uint8Array }) => ({ promise: open(data), destroy: async () => {} }) }),
  };
});

async function pdfFile(name: string, pages: number): Promise<File> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return new File([(await doc.save()) as BlobPart], name, { type: "application/pdf" });
}

const qr = (pseudonymId: string, extra: Partial<QrResult> = {}): QrResult => ({
  type: "QR_RESULT",
  pseudonymId,
  version: "A",
  ...extra,
});

describe("isPdfFile", () => {
  it("accepts by mime type or by extension", () => {
    expect(isPdfFile({ name: "x.bin", type: "application/pdf" })).toBe(true);
    expect(isPdfFile({ name: "scan.pdf", type: "" })).toBe(true);
    expect(isPdfFile({ name: "scan.png", type: "image/png" })).toBe(false);
  });
});

describe("BookletCollector", () => {
  const ref = (index: number): PdfPageRef => ({ doc: {} as PdfPageRef["doc"], index });

  it("groups consecutive pages of one pseudonym and continues with QR-less pages", () => {
    const c = new BookletCollector();
    c.addPage(qr("a"), ref(0));
    c.addPage(null, ref(1));
    c.addPage(qr("a"), ref(2));
    expect(c.booklets).toHaveLength(1);
    expect(c.booklets[0].pageRefs.map((r) => r.index)).toEqual([0, 1, 2]);
  });

  it("reopens an earlier booklet instead of duplicating it", () => {
    const c = new BookletCollector();
    c.addPage(qr("a"), ref(0));
    c.addPage(qr("b"), ref(1));
    const back = c.addPage(qr("a"), ref(2));
    expect(c.booklets.map((b) => b.pseudonymId)).toEqual(["a", "b"]);
    expect(back).toBe(c.booklets[0]);
    expect(c.booklets[0].pageRefs).toHaveLength(2);
  });

  it("opens an unmatched booklet when the first page has no QR, and keeps filling it", () => {
    const c = new BookletCollector();
    const first = c.addPage(null, ref(0));
    c.addPage(null, ref(1));
    expect(first.isUnmatched).toBe(true);
    expect(first.fallbackCode).toMatch(/^UNMATCHED-/);
    expect(first.pseudonymId).toMatch(/^[0-9a-f-]{36}$/);
    expect(c.booklets).toHaveLength(1);
    expect(first.pageRefs).toHaveLength(2);
  });

  it("derives identity from a parsable QR, else the worker's fallback code, else a random F- code", () => {
    const c = new BookletCollector();
    const parsed = c.addPage(qr("Muster, Anna_4711", { fallbackCode: "ignored" }), ref(0));
    expect(parsed).toMatchObject({ studentName: "Muster, Anna", studentNumber: "4711", fallbackCode: "Muster, Anna" });

    const viaRaw = c.addPage(qr("opaque-id", { rawText: "BG:Beispiel, Ben_12:A" }), ref(1));
    expect(viaRaw).toMatchObject({ studentNumber: "12", fallbackCode: "Beispiel, Ben" });

    expect(c.addPage(qr("opaque-2", { fallbackCode: "FB-2" }), ref(2)).fallbackCode).toBe("FB-2");
    const bare = c.addPage(qr("opaque-3"), ref(3));
    expect(bare.fallbackCode).toMatch(/^F-/);
    expect(bare.studentName).toBeUndefined();
    expect(bare.isUnmatched).toBe(false);
  });
});

describe("OmrAccumulator", () => {
  const page = { doc: null as never, index: 0 };
  const response = (over: Partial<Extract<OmrWorkerResponse, { type: "OMR_RESULT" }>> = {}) =>
    ({
      type: "OMR_RESULT",
      results: [{ exerciseId: "ex1" }, { exerciseId: "ex2" }],
      alignmentFailed: false,
      alignmentUncertain: false,
      fiducialsFound: 4,
      fiducialCorners: [0, 1, 2, 3],
      pageStats: { otsuThreshold: 100, fiducialsFound: 4, fiducialCorners: [0, 1, 2, 3] },
      ...over,
    }) as Extract<OmrWorkerResponse, { type: "OMR_RESULT" }>;

  it("keeps results per pseudonym across pages", () => {
    const acc = new OmrAccumulator();
    acc.add("a", response(), undefined, page);
    acc.add("b", response({ results: [{ exerciseId: "ex3" } as any] }), undefined, page);
    acc.add("a", response(), undefined, page);
    expect(acc.resultsFor("a")).toHaveLength(4);
    expect(acc.resultsFor("b").map((r) => r.result.exerciseId)).toEqual(["ex3"]);
    expect(acc.resultsFor("unknown")).toEqual([]);
  });

  it("summarises alignment failures, the weakest fiducial count and missing corners in order of discovery", () => {
    const acc = new OmrAccumulator();
    expect(acc.summary()).toEqual({ alignmentFailures: 0, minFiducialsFound: null, missingCorners: [] });
    acc.add("a", response({ alignmentFailed: true, fiducialsFound: 3, fiducialCorners: [0, 1, 3] }), undefined, page);
    acc.add("a", response({ alignmentFailed: true, fiducialsFound: 2, fiducialCorners: [1, 2] }), undefined, page);
    acc.add("a", response(), undefined, page);
    expect(acc.summary()).toEqual({
      alignmentFailures: 2,
      minFiducialsFound: 2,
      missingCorners: ["top-right", "bottom-left", "top-left"],
    });
  });
});

describe("ingestScans", () => {
  let key: CryptoKey;

  beforeEach(async () => {
    calls.length = 0;
    saved.students.length = 0;
    saved.submissions.length = 0;
    saved.scores.length = 0;
    existingStudents.rows = [];
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ({ getImageData: () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }) }),
      }),
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const omrOk: OmrWorkerResponse = {
    type: "OMR_RESULT",
    results: [
      { exerciseId: "ex1", pageIndex: 0, selectedOptions: [1], score: 1, confidence: "high", flaggedOptions: [], bubbles: [] },
    ],
    alignmentFailed: false,
    alignmentUncertain: false,
    fiducialsFound: 4,
    fiducialCorners: [0, 1, 2, 3],
    pageStats: { otsuThreshold: 90, fiducialsFound: 4, fiducialCorners: [0, 1, 2, 3] },
  };

  function makeDeps(overrides: Partial<IngestDeps> = {}) {
    // Pages 1 and 3 carry a QR ("Muster, Anna" then "Beispiel, Ben"); the rest read no QR.
    const qrAnswers: (QrResult | null)[] = [qr("Muster, Anna_1"), null, qr("Beispiel, Ben_2"), null];
    let qrCall = 0;
    const progress: IngestProgress[] = [];
    const deps: IngestDeps = {
      examId: "exam-1",
      getSessionKey: () => key,
      qrPool: {
        dispatch: vi.fn(async () => {
          const answer = qrAnswers[qrCall++];
          return { type: "QR_CODES" as const, texts: answer ? [answer.pseudonymId] : [] };
        }),
      },
      omrPool: null,
      getOmrContext: () => null,
      omrSettings: defaultOmrProfile(),
      monitor: { checkMemoryHealth: vi.fn() },
      onProgress: (p) => progress.push(p),
      ...overrides,
    };
    return { deps, progress };
  }

  it("groups pages into booklets, saves student, submission and scores in order, and reports progress", async () => {
    const { deps, progress } = makeDeps();
    const files = [await pdfFile("a.pdf", 3), await pdfFile("b.pdf", 1)];

    const result = await ingestScans(files, deps);

    expect(result).toMatchObject({ fileCount: 2, pageCount: 4, bookletCount: 2, warnings: [] });
    expect(calls).toEqual(["student:Muster, Anna", "submission", "scores:0", "student:Beispiel, Ben", "submission", "scores:0"]);
    // The raw QR value goes only into the sealed identity; both rows carry the keyed pseudonym.
    expect(saved.students.map((s) => [s.pseudonymRaw, s.pseudonymHmac, s.examId, s.studentNumber])).toEqual([
      ["Muster, Anna_1", "keyed:Muster, Anna_1", "exam-1", "1"],
      ["Beispiel, Ben_2", "keyed:Beispiel, Ben_2", "exam-1", "2"],
    ]);
    expect(saved.submissions.map((s) => [s.pseudonymHmac, s.pseudonymVersion])).toEqual([
      ["keyed:Muster, Anna_1", 2],
      ["keyed:Beispiel, Ben_2", 2],
    ]);

    // The sealed scan is the assembled booklet: Anna got pages 1-2 of a.pdf, Ben page 3 plus b.pdf.
    const sealedPages = async (i: number) => {
      const { id, scanCt, scanIv } = saved.submissions[i];
      const bytes = await openScan(id, scanCt, scanIv, key);
      return (await PDFDocument.load(bytes)).getPageCount();
    };
    expect(await sealedPages(0)).toBe(2);
    expect(await sealedPages(1)).toBe(2);

    expect(progress.map((p) => [p.phase, p.progress])).toEqual([
      ["analyzing", 0],
      ["scanning", 13],
      ["scanning", 25],
      ["scanning", 38],
      ["scanning", 50],
      ["saving", 75],
      ["saving", 100],
    ]);
    expect(progress[1]).toMatchObject({ current: 1, total: 4, fileName: "a.pdf" });
    expect(progress[4]).toMatchObject({ current: 4, total: 4, fileName: "b.pdf" });
    expect(progress[5]).toMatchObject({ current: 1, total: 2, pages: 2 });
    expect(deps.monitor!.checkMemoryHealth).toHaveBeenCalledTimes(4);
  });

  // Regression (#462): without a key the scan was stored unsealed under a zero IV and the student saved with a null key.
  it("stops before saving anything when no session key is held", async () => {
    const { deps } = makeDeps({ getSessionKey: () => null });
    const err = await ingestScans([await pdfFile("a.pdf", 1)], deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IngestStopped);
    expect((err as IngestStopped).reason).toBe("locked");
    expect(calls).toEqual([]);
  });

  /** A QR pool answering per call: a string list is the page's codes, an Error is a failed reader. */
  const qrPoolOf = (answers: (string[] | Error)[]) => {
    let call = 0;
    return {
      dispatch: vi.fn(async () => {
        const answer = answers[call++] ?? [];
        if (answer instanceof Error) throw answer;
        return { type: "QR_CODES" as const, texts: answer };
      }),
    };
  };

  // Regression (#462): one page that failed to render rejected the whole upload before any booklet was saved.
  it("keeps a page that cannot be rendered as its own unmatched scan and saves the rest", async () => {
    let canvases = 0;
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => (++canvases === 2 ? null : { getImageData: () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }) }),
      }),
    });
    const { deps } = makeDeps({ qrPool: qrPoolOf([["Muster, Anna_1"], []]) });
    const result = await ingestScans([await pdfFile("a.pdf", 3)], deps);
    expect(result.warnings).toMatchObject([{ kind: "pageUnread", fileName: "a.pdf", page: 2, kept: true }]);
    expect(result.pageCount).toBe(3);
    expect(result.bookletCount).toBe(2);
    // Page 3 (no code) still follows Anna; page 2 is kept alone, never glued to her.
    expect(result.report.map((r) => [r.filePage, r.student, r.scan])).toEqual([
      [1, "sticker", "Muster, Anna"],
      [2, "unread", expect.stringMatching(/^UNMATCHED-/)],
      [3, "continued", "Muster, Anna"],
    ]);
  });

  // Regression (#462): a failed QR reader read as "no code", so the page was glued to the previous student.
  it("keeps a page whose QR decode failed apart from the previous student", async () => {
    const { deps } = makeDeps({ qrPool: qrPoolOf([["Muster, Anna_1"], new Error("worker crashed"), []]) });
    const result = await ingestScans([await pdfFile("a.pdf", 3)], deps);
    expect(result.warnings).toMatchObject([{ kind: "pageUnread", page: 2, kept: true }]);
    expect(result.report.map((r) => r.student)).toEqual(["sticker", "unread", "continued"]);
    expect(saved.submissions).toHaveLength(2);
  });

  it("stops the upload when the QR reader fails on consecutive pages", async () => {
    const { deps } = makeDeps({ qrPool: qrPoolOf([["Muster, Anna_1"], new Error("wasm"), new Error("wasm")]) });
    const err = await ingestScans([await pdfFile("a.pdf", 3)], deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IngestStopped);
    expect((err as IngestStopped).reason).toBe("qrFailed");
    expect(calls).toEqual([]);
  });

  // Regression (#462): a file pdf.js opened but pdf-lib rejected failed the whole upload.
  it("skips a file pdf-lib cannot load with a warning and saves the other files", async () => {
    const load = PDFDocument.load.bind(PDFDocument);
    let rejected = false;
    vi.spyOn(PDFDocument, "load").mockImplementation(async (bytes, opts) => {
      if (opts?.ignoreEncryption && !rejected) {
        rejected = true;
        throw new Error("bad xref");
      }
      return load(bytes, opts);
    });
    const { deps } = makeDeps({ qrPool: qrPoolOf([["Muster, Anna_1"]]) });
    const result = await ingestScans([await pdfFile("odd.pdf", 2), await pdfFile("ok.pdf", 1)], deps);
    expect(result.warnings).toMatchObject([{ kind: "pdfUnreadable", fileName: "odd.pdf" }]);
    expect(result.bookletCount).toBe(1);
    expect(saved.submissions).toHaveLength(1);
  });

  it("runs OMR on pages whose template has content, with one run snapshot for the whole upload", async () => {
    const omrDispatch = vi.fn(async () => omrOk);
    const { deps } = makeDeps({
      omrPool: { dispatch: omrDispatch },
      getOmrContext: () => ({
        templates: [
          {
            hash: "hash-1",
            payload: {
              pages: [
                { pageIndex: 0, bubbles: [{} as any], fiducials: [] } as any,
                { pageIndex: 1, bubbles: [], fiducials: [] } as any, // blank template page: skipped
              ],
            },
          },
        ],
        answerKeys: [],
      }),
    });

    const result = await ingestScans([await pdfFile("a.pdf", 3)], deps);

    // Anna's page 1 (template page 0) is detected; her page 2 maps to the empty template page 1. Ben's page 3 is his booklet's page 0, so it is detected too.
    expect(omrDispatch).toHaveBeenCalledTimes(2);
    expect(result.omr).toEqual({ alignmentFailures: 0, minFiducialsFound: 4, missingCorners: [] });
    expect(saved.scores.map((s) => s.scores.length)).toEqual([1, 1]);
    const [annaScores, benScores] = saved.scores;
    expect(annaScores.subId).toBe(saved.submissions[0].id);
    expect(annaScores.scores[0].submissionId).toBe(annaScores.subId);
    const runs = [annaScores, benScores].map((s) => s.scores[0].omrMeta.run);
    expect(runs[0].runId).toBe(runs[1].runId);
    expect(runs[0]).toMatchObject({ trigger: "scan", templateHash: "hash-1" });
    expect(calls.filter((c) => c.startsWith("scores"))).toEqual(["scores:1", "scores:1"]);
  });

  it("reads each page with the newest pin that fits and records it on the row (issue #239)", async () => {
    const page = { pageIndex: 0, bubbles: [{} as any], fiducials: [] } as any;
    const withFit = (templateFit: number): OmrWorkerResponse => ({ ...omrOk, pageStats: { ...(omrOk as any).pageStats, templateFit } });
    // The newest pin is another layout (low fit); the older pin is the printed one.
    const omrDispatch = vi.fn(async (req: any) => withFit(req.pageTemplate.tag === "old" ? 0.95 : 0.2));
    const { deps } = makeDeps({
      omrPool: { dispatch: omrDispatch },
      getOmrContext: () => ({
        templates: [
          { hash: "new", pinnedAt: "2026-11-02T00:00:00Z", payload: { pages: [{ ...page, tag: "new" }] } },
          { hash: "old", pinnedAt: "2026-11-01T00:00:00Z", payload: { pages: [{ ...page, tag: "old" }] } },
        ],
        answerKeys: [],
      }),
    });
    await ingestScans([await pdfFile("a.pdf", 1)], deps);
    expect(omrDispatch).toHaveBeenCalledTimes(2);
    expect(saved.scores[0].scores[0].omrMeta.run).toMatchObject({ templateHash: "old", templatePinnedAt: "2026-11-01T00:00:00Z" });
  });

  it("records OMR failures per file and keeps going", async () => {
    const { deps } = makeDeps({
      omrPool: { dispatch: vi.fn().mockRejectedValue(new Error("worker died")) },
      getOmrContext: () => ({ templates: [{ hash: "h", payload: { pages: [{ pageIndex: 0, bubbles: [{} as any], fiducials: [] } as any] } }], answerKeys: [] }),
    });
    const result = await ingestScans([await pdfFile("a.pdf", 1)], deps);
    expect(result.bookletCount).toBe(1);
    expect(result.warnings).toMatchObject([{ kind: "omrFailed", fileName: "a.pdf" }]);
  });

  it("skips unreadable PDFs and images with a warning but still counts the files", async () => {
    const { deps } = makeDeps();
    const broken = new File([new Uint8Array([1, 2, 3])], "broken.pdf", { type: "application/pdf" });
    const image = new File([new Uint8Array([1])], "photo.png", { type: "image/png" });

    const result = await ingestScans([broken, image, await pdfFile("ok.pdf", 1)], deps);

    expect(result.fileCount).toBe(3);
    expect(result.bookletCount).toBe(1);
    expect(result.warnings.map((w) => [w.kind, "fileName" in w ? w.fileName : ""])).toEqual([
      ["pdfUnreadable", "broken.pdf"],
      ["unsupportedFile", "photo.png"],
    ]);
  });

  // Regression: the save replaces the whole sealed record, so a scan erased the e-mail imported on the Students page.
  it("keeps a listed student's e-mail, name and list flag when their sticker is scanned", async () => {
    existingStudents.rows = [
      { examId: "exam-1", pseudonymHmac: "keyed:Muster, Anna_1", pseudonymVersion: 2, studentName: "Muster, Anna-Lena", email: "anna@schule.de", mebisId: "6028356", artemisId: "4711", fromList: true },
    ];
    const { deps } = makeDeps();
    await ingestScans([await pdfFile("a.pdf", 4)], deps);
    const anna = saved.students.find((st) => st.pseudonymHmac === "keyed:Muster, Anna_1");
    expect(anna).toMatchObject({ email: "anna@schule.de", mebisId: "6028356", artemisId: "4711", fromList: true, studentName: "Muster, Anna-Lena", pseudonymRaw: "Muster, Anna_1" });
    const ben = saved.students.find((st) => st.pseudonymHmac === "keyed:Beispiel, Ben_2");
    expect(ben?.email).toBeUndefined();
  });

  it("lets a storage failure propagate after the earlier booklets were saved", async () => {
    const { saveSubmissionEncrypted } = await import("../src/lib/db/dbEncryption");
    vi.mocked(saveSubmissionEncrypted)
      .mockImplementationOnce(async () => {
        calls.push("submission");
        return "";
      })
      .mockRejectedValueOnce(new Error("quota"));
    const { deps } = makeDeps();
    await expect(ingestScans([await pdfFile("a.pdf", 3)], deps)).rejects.toThrow("quota");
    expect(calls).toEqual(["student:Muster, Anna", "submission", "scores:0", "student:Beispiel, Ben"]);
  });
});

describe("page codes (issue #220)", () => {
  const TAG = "1A2B3C4D";
  const code = (page: number, sticker?: string) => `EXM1:${TAG}:${page}${sticker ? `:${sticker}` : ""}`;

  it("reads the student from a sticker or a personalised page code, and the page number", () => {
    expect(classifyCodes([code(3)], TAG)).toMatchObject({ student: null, page: 3, foreign: false });
    expect(classifyCodes(["Muster, Anna_1", code(1)], TAG)).toMatchObject({ student: { pseudonymId: "Muster, Anna_1" }, page: 1 });
    expect(classifyCodes([code(2, "1")], TAG, new Map([["1", "Muster, Anna_1"]]))).toMatchObject({ student: { pseudonymId: "Muster, Anna_1" }, page: 2 });
  });

  it("reports a personalised page code whose ID no student has", () => {
    expect(classifyCodes([code(2, "999")], TAG, new Map())).toMatchObject({ student: null, page: 2, unknownId: "999" });
  });

  it("maps sticker IDs to payloads, but never an ID two students share", () => {
    const st = (raw: string) => ({ pseudonymRaw: raw }) as never;
    const { ids, shared } = stickerIds([st("Muster, Anna_1"), st("Beispiel, Ben_2"), st("Zweit, Zoe_2")]);
    expect([...ids]).toEqual([["1", "Muster, Anna_1"]]);
    expect([...shared]).toEqual(["2"]);
  });

  it("keeps a page number beyond the printed codes apart, and lets a printed code on the page win", () => {
    expect(classifyCodes([code(9999, "1")], TAG, new Map([["1", "Muster, Anna_1"]]))).toMatchObject({ student: { pseudonymId: "Muster, Anna_1" }, page: undefined, unprintedPage: 9999, foreign: false });
    const both = classifyCodes([code(9999), code(2)], TAG);
    expect(both.page).toBe(2);
    expect(both.unprintedPage).toBeUndefined();
  });

  it("flags a page code of another exam", () => {
    expect(classifyCodes(["EXM1:ABCDEF01:2"], TAG)).toMatchObject({ student: null, foreign: true });
  });

  const ref = (page?: number): PdfPageRef => ({ doc: {} as PDFDocument, index: 0, page });

  it("orders pages by code, holds a place for a missing page and keeps duplicates and code-less pages", () => {
    const p3 = ref(3), p1 = ref(1), dup = ref(1), none = ref(), p4 = ref(4);
    const { slots, extras } = bookletLayout([p3, p1, dup, none, p4], 4);
    expect(slots).toEqual([p1, 2, p3, p4]);
    expect(extras).toEqual([dup, none]);
  });

  it("never drops a page: every scanned page is a slot or an extra", () => {
    const refs = [ref(5), ref(2), ref(2), ref(), ref(9)];
    const { slots, extras } = bookletLayout(refs, 4);
    const placed = [...slots.filter((s) => typeof s !== "number"), ...extras];
    expect(placed).toHaveLength(refs.length);
    expect(new Set(placed)).toEqual(new Set(refs));
  });

  it("keeps scan order without codes (older exams)", () => {
    const refs = [ref(), ref(), ref()];
    expect(bookletLayout(refs, 2)).toEqual({ slots: refs, extras: [] });
  });
});

describe("extra paper (issue #228)", () => {
  const TAG = "1A2B3C4D";
  const ref = (opts: { page?: number; extra?: boolean } = {}): PdfPageRef => ({ doc: {} as PDFDocument, index: 0, ...opts });

  it("reads an extra sheet as such, with its student from the sticker, never as a sticker or another exam", () => {
    expect(classifyCodes(["EXM1:X"], TAG)).toMatchObject({ student: null, foreign: false, extra: true });
    expect(classifyCodes(["Muster, Anna_1", "EXM1:X"], TAG)).toMatchObject({ student: { pseudonymId: "Muster, Anna_1" }, extra: true });
    expect(classifyCodes([`EXM1:${TAG}:2`], TAG).extra).toBeUndefined();
  });

  it("puts extra sheets after the exam's pages, with and without page codes, and drops none", () => {
    const p1 = ref({ page: 1 }), x1 = ref({ extra: true }), p2 = ref({ page: 2 }), x2 = ref({ extra: true });
    expect(bookletLayout([p1, x1, p2, x2], 2)).toEqual({ slots: [p1, p2], extras: [x1, x2] });
    const a = ref(), b = ref();
    expect(bookletLayout([x1, a, b], 2)).toEqual({ slots: [a, b], extras: [x1] });
  });

  it("joins an earlier scan only with no printed page, and code-less pages only in page-coded exams", () => {
    const booklet = (pageRefs: PdfPageRef[], isUnmatched = false) => ({ pageRefs, isUnmatched });
    expect(onlyExtraPaper(booklet([ref({ extra: true }), ref({ extra: true })]), false)).toBe(true);
    expect(onlyExtraPaper(booklet([ref({ extra: true }), ref()]), true)).toBe(true);
    // Without page codes a full re-scan has no codes either: it must not be appended.
    expect(onlyExtraPaper(booklet([ref(), ref()]), false)).toBe(false);
    expect(onlyExtraPaper(booklet([ref({ page: 1 }), ref({ extra: true })]), true)).toBe(false);
    expect(onlyExtraPaper(booklet([ref({ extra: true })], true), true)).toBe(false);
    expect(onlyExtraPaper(booklet([]), true)).toBe(false);
  });
});

describe("studentToWrite (issue #298)", () => {
  const row = (extra: Partial<StudentRecord> = {}): StudentRecord => ({ examId: "e", pseudonymHmac: "h", studentName: "Adam, Lena", piiCt: new Uint8Array(0), piiIv: new Uint8Array(12), ...extra });

  it("never writes over a stored row that failed to decrypt", () => {
    expect(studentToWrite(row({ studentName: "", decryptFailed: "error" }), row({ studentName: "Scan" }))).toBeNull();
    expect(studentToWrite(row({ studentName: "", decryptFailed: "locked" }), row())).toBeNull();
  });

  it("merges onto a readable row and writes a new student as scanned", () => {
    expect(studentToWrite(row({ email: "a@example.org" }), row({ studentName: "Scan" }))?.email).toBe("a@example.org");
    expect(studentToWrite(undefined, row({ studentName: "Scan" }))?.studentName).toBe("Scan");
  });

  // Regression (issue #455): the merge listed fields by hand and dropped the course link and per-exam overrides.
  it("keeps the course link and per-exam overrides of a course-synced student", () => {
    const merged = studentToWrite(row({ rosterStudentId: "r1", examOverrides: ["email"], studentName: "" }), row({ studentName: "Scan", pseudonymHmac: "k" }));
    expect(merged).toMatchObject({ rosterStudentId: "r1", examOverrides: ["email"], studentName: "Scan", pseudonymHmac: "k" });
  });
});

describe("tiltCountAfter", () => {
  const doc = {} as PDFDocument;
  const measured = [{ doc, index: 0, tiltDeg: 2 }, { doc, index: 1, tiltDeg: 0.1 }];

  it("counts a new scan's tilted pages", () => {
    expect(tiltCountAfter(measured, 1, null)).toBe(1);
  });

  it("keeps the stored count when nothing was measured", () => {
    expect(tiltCountAfter([{ doc, index: 0 }], 0, null)).toBeUndefined();
  });

  it("adds to a measured earlier scan and never touches a graded one", () => {
    expect(tiltCountAfter(measured, 1, { graded: false, tiltedPages: 2 })).toBe(3);
    expect(tiltCountAfter(measured, 1, { graded: true, tiltedPages: 2 })).toBeUndefined();
  });

  it("leaves an unmeasured earlier scan unmeasured unless this upload adds tilted pages", () => {
    expect(tiltCountAfter(measured, 0, { graded: false, tiltedPages: null })).toBeUndefined();
    expect(tiltCountAfter(measured, 1, { graded: false, tiltedPages: null })).toBe(1);
  });
});

// Pages that must stay together whatever the roster holds or the order they come in (docs/dev/multi_sheet_exams.md "Scanning"). Synthetic replay of a real class scan: each copy is p1 (page code with sticker ID + name sticker), p2 (page code with sticker ID only), an extra sheet's front (EXM1:X + sticker) and back (EXM1:X).
describe("grouping one student's pages (personalised copies)", () => {
  let key: CryptoKey;
  const TAG = examTag("exam-1");
  const pc = (page: number, id: string) => `EXM1:${TAG}:${page}:${id}`;
  const STUDENTS = [
    { raw: "Adler, Ada_101", id: "101" },
    { raw: "Brandt, Ben_102", id: "102" },
    { raw: "Conrad, Cleo_103", id: "103" },
    { raw: "Dietz, Dora_104", id: "104" },
  ];
  /** The four pages of one copy with extra paper; *sticker* is the sticker's payload as printed. */
  const copy = (s: { raw: string; id: string }, sticker = s.raw) => [[pc(1, s.id), sticker], [pc(2, s.id)], ["EXM1:X", sticker], ["EXM1:X"]];
  const blankPages = { pageIndex: 0, bubbles: [], fiducials: [] } as any;

  beforeEach(async () => {
    saved.students.length = 0;
    saved.submissions.length = 0;
    saved.scores.length = 0;
    existingStudents.rows = [];
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => ({ getImageData: () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }) }) }),
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** One upload of *pages* (the QR texts each page reads), one PDF page per entry, each with its own width so the stored scans can be read back. */
  async function upload(pages: string[][], omrPool: IngestDeps["omrPool"] = null, templatePages: any[] = [blankPages, { ...blankPages, pageIndex: 1 }]) {
    // A page without a usable page code is looked at twice more (the code's two spots), which read nothing here.
    const answers = pages.flatMap((texts) => (texts.some((t) => t.startsWith("EXM1:") && !t.startsWith(`EXM1:${TAG}:9999`)) ? [texts] : [texts, [], []]));
    let call = 0;
    const doc = await PDFDocument.create();
    pages.forEach((_, i) => doc.addPage([500 + i, 842]));
    const file = new File([(await doc.save()) as BlobPart], "class.pdf", { type: "application/pdf" });
    const deps: IngestDeps = {
      examId: "exam-1",
      getSessionKey: () => key,
      qrPool: { dispatch: vi.fn(async () => ({ type: "QR_CODES" as const, texts: answers[call++] ?? [] })) },
      omrPool,
      getOmrContext: () => ({ templates: [{ hash: "h", payload: { pages: templatePages } }], answerKeys: [] }),
      omrSettings: defaultOmrProfile(),
      pageCodes: true,
    };
    return ingestScans([file], deps);
  }

  /** Each saved scan as its pages: the uploaded page's index, or `-n` for the placeholder of page n; keyed by the student's raw. */
  async function scans(): Promise<Record<string, number[]>> {
    const lib = await import("pdf-lib");
    const { placeholderOf } = await import("../src/lib/scan/scanPdf");
    const out: Record<string, number[]> = {};
    for (const sub of saved.submissions) {
      const doc = await PDFDocument.load(await openScan(sub.id, sub.scanCt, sub.scanIv, key));
      const raw = saved.students.find((st) => st.pseudonymHmac === sub.pseudonymHmac)?.fallbackCode ?? sub.pseudonymHmac;
      out[raw] = doc.getPages().map((p) => {
        const missing = placeholderOf(lib, p);
        return missing === null ? Math.round(p.getWidth()) - 500 : -missing;
      });
    }
    return out;
  }

  const roster = () => STUDENTS.map((s) => ({ examId: "exam-1", pseudonymHmac: `keyed:${s.raw}`, pseudonymVersion: 2, pseudonymRaw: s.raw, fromList: true }));
  const expected = { "Adler, Ada": [0, 1, 2, 3], "Brandt, Ben": [4, 5, 6, 7], "Conrad, Cleo": [8, 9, 10, 11], "Dietz, Dora": [12, 13, 14, 15] };

  it("keeps every copy whole without a roster (a ZIP import brings no students)", async () => {
    const result = await upload(STUDENTS.flatMap((s) => copy(s)));
    expect(await scans()).toEqual(expected);
    expect(result.warnings).toEqual([]);
    expect(result.report.filter((r) => r.student === "learned")).toHaveLength(4);
    expect(result.report.every((r) => r.placement === "slot" || r.placement === "extra")).toBe(true);
  });

  it("keeps every copy whole with the roster", async () => {
    existingStudents.rows = roster();
    const result = await upload(STUDENTS.flatMap((s) => copy(s)));
    expect(await scans()).toEqual(expected);
    expect(result.warnings).toEqual([]);
  });

  it("joins a sticker that spells the student's raw differently", async () => {
    existingStudents.rows = roster();
    const result = await upload(STUDENTS.flatMap((s, i) => copy(s, i === 3 ? "Dietz,  Dora_104" : s.raw)));
    expect(await scans()).toEqual(expected);
    expect(result.bookletCount).toBe(4);
  });

  it("joins page 2 read before page 1, without a roster", async () => {
    const [p1, p2, x1, x2] = copy(STUDENTS[0]);
    await upload([p2, p1, x1, x2]);
    expect(await scans()).toEqual({ "Adler, Ada": [1, 0, 2, 3] });
  });

  it("puts a back page whose code was not read behind its front, with a note", async () => {
    const [p1, , x1, x2] = copy(STUDENTS[0]);
    const result = await upload([p1, [], x1, x2]);
    expect(await scans()).toEqual({ "Adler, Ada": [0, 1, 2, 3] });
    expect(result.warnings).toMatchObject([{ kind: "inferredPages", student: "Adler, Ada", pages: [2] }]);
    expect(result.report[1]).toMatchObject({ student: "continued", placement: "inferred", position: 2 });
  });

  it("keeps a page whose code names a page beyond the printed codes as loose paper with a note", async () => {
    const [p1, , x1, x2] = copy(STUDENTS[0]);
    const result = await upload([p1, [pc(9999, STUDENTS[0].id)], x1, x2]);
    expect(await scans()).toEqual({ "Adler, Ada": [0, -2, 1, 2, 3] });
    expect(result.warnings.map((w) => w.kind).sort((a, b) => a.localeCompare(b))).toEqual(["missingPages", "unprintedPages"]);
    expect(result.warnings).toContainEqual(expect.objectContaining({ kind: "unprintedPages", student: "Adler, Ada", pages: [9999] }));
    expect(result.report[1]).toMatchObject({ codes: { page: 9999 }, placement: "loose", position: 3 });
  });

  it("stores a scan of only such a page with that one page, its MC answers unread", async () => {
    const omrPool = { dispatch: vi.fn() };
    const result = await upload([[pc(9999, STUDENTS[0].id)]], omrPool, [{ ...blankPages, bubbles: [{}] }]);
    expect(Object.values(await scans())).toEqual([[0]]);
    expect(omrPool.dispatch).not.toHaveBeenCalled();
    expect(result.pageCount).toBe(1);
  });

  it("never infers a page whose boxes do not fit the template", async () => {
    const [p1, , x1, x2] = copy(STUDENTS[0]);
    const withBoxes = { ...blankPages, pageIndex: 1, bubbles: [{}] };
    const misfit = { type: "OMR_RESULT", results: [], alignmentFailed: false, alignmentUncertain: false, fiducialsFound: 4, pageStats: { otsuThreshold: 90, fiducialsFound: 4, templateFit: 0.2 } };
    const omrPool = { dispatch: vi.fn(async () => misfit as any) };
    const result = await upload([p1, [], x1, x2], omrPool, [blankPages, withBoxes]);
    expect(omrPool.dispatch).toHaveBeenCalledTimes(1);
    expect(await scans()).toEqual({ "Adler, Ada": [0, -2, 1, 2, 3] });
    expect(result.warnings.map((w) => w.kind).sort((a, b) => a.localeCompare(b))).toEqual(["extraPages", "missingPages"]);
  });

  it("keeps a code-less page after the extra sheet next to the exam, before the extra sheet, and notes it", async () => {
    const [p1, , x1, x2] = copy(STUDENTS[0]);
    const result = await upload([p1, x1, x2, []]);
    expect(await scans()).toEqual({ "Adler, Ada": [0, -2, 3, 1, 2] });
    expect(result.warnings.map((w) => w.kind).sort((a, b) => a.localeCompare(b))).toEqual(["extraPages", "missingPages"]);
  });

  it("leaves an ID two students share unmatched, with a note", async () => {
    existingStudents.rows = [
      { examId: "exam-1", pseudonymHmac: "keyed:Adler, Ada_7", pseudonymVersion: 2, pseudonymRaw: "Adler, Ada_7" },
      { examId: "exam-1", pseudonymHmac: "keyed:Brandt, Ben_7", pseudonymVersion: 2, pseudonymRaw: "Brandt, Ben_7" },
    ];
    const result = await upload([[pc(2, "7")]]);
    expect(result.warnings).toContainEqual(expect.objectContaining({ kind: "sharedId", id: "7" }));
    expect(saved.students.map((st) => st.fallbackCode)).toEqual(["ID-7"]);
  });

  it("never learns an ID two different students' stickers claim", async () => {
    const result = await upload([["Adler, Ada_5"], ["Brandt, Ben_5"], [pc(2, "5")]]);
    expect(result.warnings).toContainEqual(expect.objectContaining({ kind: "unknownId", id: "5" }));
    expect(saved.students.map((st) => st.fallbackCode)).toContain("ID-5");
  });

  it("joins the exam's earlier unmatched ID scan instead of creating a second student", async () => {
    existingStudents.rows = [{ examId: "exam-1", pseudonymHmac: "keyed:uuid-1", pseudonymVersion: 2, pseudonymRaw: "uuid-1", fallbackCode: "ID-9" }];
    await upload([[pc(2, "9")]]);
    expect(saved.students.map((st) => st.pseudonymRaw)).toEqual(["uuid-1"]);
  });
});

describe("resolveIds and inferBackPage", () => {
  const doc = {} as PDFDocument;
  const ref = (index: number, extra: Partial<PdfPageRef> = {}): PdfPageRef => ({ doc, index, seq: index, ...extra });

  it("moves an ID booklet into the student's booklet in scan order and re-keys its readings", () => {
    const c = new BookletCollector();
    const p2 = ref(0, { page: 2 });
    const p1 = ref(1, { page: 1 });
    c.addPage(null, p2, { unknownId: "1" });
    c.addPage(qr("Muster, Anna_1"), p1);
    const moves: string[][] = [];
    const outcome = c.resolveIds(new Map([["1", "Muster, Anna_1"]]), (from, to) => moves.push([from, to]));
    expect(c.booklets).toHaveLength(1);
    expect(c.booklets[0].pageRefs).toEqual([p2, p1]);
    expect(moves[0][1]).toBe("Muster, Anna_1");
    expect(outcome.unresolved).toEqual([]);
  });

  it("never joins a named booklet whose name differs", () => {
    const c = new BookletCollector();
    c.addPage(qr("Muster, Anna_1"), ref(0));
    c.addPage(qr("Other, Otto_1"), ref(1));
    c.resolveIds(new Map([["1", "Muster, Anna_1"]]), () => {});
    expect(c.booklets).toHaveLength(2);
  });

  it("keeps pages of another version loose when an ID booklet joins", () => {
    const c = new BookletCollector();
    c.addPage(qr("Muster, Anna_1"), ref(0, { page: 1 })).versionLabel = "A";
    const b = c.addPage(null, ref(1, { page: 2 }), { unknownId: "1" });
    b.versionLabel = "B";
    const outcome = c.resolveIds(new Map([["1", "Muster, Anna_1"]]), () => {});
    expect(outcome.mixed).toMatchObject([{ other: "B" }]);
    expect(c.booklets[0].pageRefs[1]).toMatchObject({ otherVersion: "B" });
    expect(c.booklets[0].pageRefs[1].page).toBeUndefined();
  });

  it("gives a read page code the slot an inferred page took, when the ID booklet joins", () => {
    const c = new BookletCollector();
    const guess = ref(1, { page: 2, inferred: true });
    c.addPage(qr("Muster, Anna_1"), ref(0, { page: 1 }));
    c.addPage(qr("Muster, Anna_1"), guess);
    const real = ref(2, { page: 2 });
    c.addPage(null, real, { unknownId: "1" });
    c.resolveIds(new Map([["1", "Muster, Anna_1"]]), () => {});
    expect(real.page).toBe(2);
    expect(guess.page).toBeUndefined();
    expect(guess.inferred).toBeUndefined();
  });

  it("infers only a back page right after an odd front page of the same file, inside the exam", () => {
    const front = ref(0, { page: 1 });
    const back = ref(1);
    expect(inferBackPage({ pageRefs: [front, back] }, back, 2)).toBe(2);
    expect(inferBackPage({ pageRefs: [front, back] }, back, 1)).toBeNull();
    expect(inferBackPage({ pageRefs: [ref(0, { page: 2 }), back] }, back, 4)).toBeNull();
    const extra = ref(1, { extra: true });
    expect(inferBackPage({ pageRefs: [front, extra] }, extra, 2)).toBeNull();
    const gap = ref(3);
    expect(inferBackPage({ pageRefs: [front, gap] }, gap, 2)).toBeNull();
    expect(inferBackPage({ pageRefs: [front, ref(5, { page: 2 }), back] }, back, 2)).toBeNull();
  });
});
