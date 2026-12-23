/** Scan ingest, grouping (docs/dev/multi_sheet_exams.md "Scanning"): what a page's codes say, which student's booklet it joins, and the order a booklet's pages are stored in. Pure; no storage, no rendering. */
import type { PDFDocument } from "pdf-lib";
import type { StudentRecord } from "#lib/db/schema";
import { codeMatchesExam, isExtraSheetCode, isPrintedPage, parsePageCode } from "#lib/exam/pageCodes";
import { qrResultOf, type QrResult } from "#lib/scan/qrText";
import { parseStudentQr, stickerRawOf } from "#lib/utils/studentQr";
import { randomCode } from "#lib/utils/randomCode";

export interface PdfPageRef {
  doc: PDFDocument;
  index: number;
  /** Printed page number from the page's code (multi-sheet exams); absent on pages without a readable code. */
  page?: number;
  /** The page number was inferred from the sheet (a back page whose code was not read), not read: the teacher gets a note. */
  inferred?: boolean;
  /** The version label its page code named when that differed from its booklet's: kept loose, never read (`mixedVersions`). */
  otherVersion?: string;
  /** The page number its page code named when no such page is printed (`isPrintedPage`): kept loose, never read. */
  unprintedPage?: number;
  /** The unsplit A3 page this half came from, kept with the scan (issue #220). */
  original?: { doc: PDFDocument; index: number };
  /** A side of an extra sheet (code `EXM1:X`, issue #228): kept after the exam's pages, never read by OMR. */
  extra?: boolean;
  /** The page's tilt from its corner markers (clockwise on screen), when measured; the page is stored as scanned. */
  tiltDeg?: number;
  /** Upload only, while the page is read: its tilt is still to be measured. */
  measureTilt?: boolean;
  /** Upload only: the order the page was read in, so merged booklets keep scan order. */
  seq?: number;
}

export interface StudentBooklet {
  pseudonymId: string;
  fallbackCode: string;
  studentName?: string;
  studentNumber?: string;
  isUnmatched: boolean;
  pageRefs: PdfPageRef[];
  /** The version label its first page code named (A for a code without one, issues #339, #348); absent while no page code was read. */
  versionLabel?: string;
}

/** The fallback code of the unmatched booklet that collects pages whose personalised page code names sticker ID *id*. */
export const idFallbackCode = (id: string) => `ID-${id}`;

/** The sticker ID an `ID-x` fallback code names, else null. */
export function idOfFallbackCode(code: string | undefined): string | null {
  return code?.startsWith("ID-") ? code.slice(3) || null : null;
}

/** What a booklet merge in `BookletCollector.resolveIds` reports. */
export interface ResolveOutcome {
  /** Sticker IDs of `ID-x` booklets nobody could be found for. */
  unresolved: string[];
  /** Booklets whose pages named another version than the booklet they joined: those pages stay loose. */
  mixed: { booklet: StudentBooklet; other: string }[];
  /** The booklets that took pages of an `ID-x` booklet, with the pages taken. */
  resolved: { booklet: StudentBooklet; refs: PdfPageRef[] }[];
}

/** Groups scanned pages into per-student booklets, in scan order. */
export class BookletCollector {
  readonly booklets: StudentBooklet[] = [];
  private current: StudentBooklet | null = null;

  /** *reuse* maps an `ID-x` fallback code to the raw of the exam's unmatched student that already has it, so a later scan joins that student instead of creating a second one. */
  constructor(private readonly reuse: ReadonlyMap<string, string> = new Map()) {}

  /** A QR page joins the booklet of its pseudonym (current one first, then any earlier one) or opens a new one. A page without QR continues the current booklet, or opens an unmatched one if there is none yet. A page of another exam (`foreign`) opens its own unmatched booklet; a page code with an ID nobody has joins the unmatched booklet of that ID. An unreadable page (`alone`) gets an unmatched booklet of its own and the current booklet goes on. */
  addPage(qr: QrResult | null, pageRef: PdfPageRef, opts: { foreign?: boolean; unknownId?: string; alone?: boolean } = {}): StudentBooklet {
    if (opts.alone) {
      const own = this.openUnmatched();
      own.pageRefs.push(pageRef);
      return own;
    }
    if (opts.foreign) {
      this.current = this.openUnmatched();
    } else if (opts.unknownId) {
      const code = idFallbackCode(opts.unknownId);
      this.current = this.booklets.find((b) => b.isUnmatched && b.fallbackCode === code) ?? this.openUnmatched(code);
    } else if (qr) {
      if (this.current?.pseudonymId !== qr.pseudonymId) {
        this.current = this.booklets.find((b) => b.pseudonymId === qr.pseudonymId) ?? this.open(bookletFromQr(qr));
      }
    } else {
      this.current ??= this.openUnmatched();
    }
    this.current.pageRefs.push(pageRef);
    return this.current;
  }

  /** After the whole upload was read (so the order of pages never matters): every `ID-x` booklet whose ID now names a student, and every booklet whose sticker spells a student's raw differently (same ID, same name), joins that student's booklet, or becomes it. *ids* maps sticker IDs to raws (roster and stickers read in this upload); *move* re-keys the booklet's OMR readings; *differ* tells two version labels apart. */
  resolveIds(ids: ReadonlyMap<string, string>, move: (from: string, to: string) => void, differ: (a: string, b: string) => boolean = (a, b) => a !== b): ResolveOutcome {
    const outcome: ResolveOutcome = { unresolved: [], mixed: [], resolved: [] };
    for (const booklet of [...this.booklets]) { // NOSONAR: a copy, as merging removes booklets from the list
      if (!this.booklets.includes(booklet)) continue;
      const idBooklet = booklet.isUnmatched ? idOfFallbackCode(booklet.fallbackCode) : null;
      const qr = studentFor(booklet, idBooklet, ids);
      if (qr === undefined && idBooklet) outcome.unresolved.push(idBooklet);
      if (!qr) continue;
      const into = this.mergeInto(booklet, qr, move, differ, outcome);
      if (idBooklet) outcome.resolved.push({ booklet: into, refs: [...booklet.pageRefs] });
    }
    return outcome;
  }

  private mergeInto(source: StudentBooklet, qr: QrResult, move: (from: string, to: string) => void, differ: (a: string, b: string) => boolean, outcome: ResolveOutcome): StudentBooklet {
    const into = this.booklets.find((b) => b !== source && !b.isUnmatched && b.pseudonymId === qr.pseudonymId);
    const from = source.pseudonymId;
    if (!into) {
      Object.assign(source, { ...bookletFromQr(qr), pageRefs: source.pageRefs, versionLabel: source.versionLabel });
      move(from, source.pseudonymId);
      return source;
    }
    if (into.versionLabel && source.versionLabel && differ(into.versionLabel, source.versionLabel)) {
      // Like `placeCoded`: pages of another version are kept loose, never read with the wrong template.
      for (const ref of source.pageRefs) {
        if (ref.page !== undefined) ref.otherVersion = source.versionLabel;
        delete ref.page;
        delete ref.inferred;
      }
      outcome.mixed.push({ booklet: into, other: source.versionLabel });
    }
    into.versionLabel ??= source.versionLabel;
    into.pageRefs.push(...source.pageRefs);
    for (const ref of into.pageRefs) if (ref.page !== undefined && !ref.inferred) yieldInferred(into.pageRefs, ref.page, ref);
    // Scan order, whatever booklet a page was read into first.
    into.pageRefs.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    this.booklets.splice(this.booklets.indexOf(source), 1);
    if (this.current === source) this.current = into;
    move(from, into.pseudonymId);
    return into;
  }

  private openUnmatched(fallbackCode = `UNMATCHED-${randomCode()}`): StudentBooklet {
    return this.open({ pseudonymId: this.reuse.get(fallbackCode) ?? crypto.randomUUID(), fallbackCode, isUnmatched: true, pageRefs: [] });
  }

  private open(booklet: StudentBooklet): StudentBooklet {
    this.booklets.push(booklet);
    return booklet;
  }
}

/** The student *booklet* belongs to by its sticker ID, when that is another booklet's: undefined when the ID names nobody, null when nothing is to move. A named booklet only joins when the name agrees too: an ID alone never moves one student's pages to another. */
function studentFor(booklet: StudentBooklet, idBooklet: string | null, ids: ReadonlyMap<string, string>): QrResult | null | undefined {
  const id = idBooklet ?? (booklet.isUnmatched ? null : booklet.studentNumber?.trim());
  if (!id) return null;
  const raw = ids.get(id);
  if (!raw) return undefined;
  const qr = qrResultOf(raw);
  if (qr.pseudonymId === booklet.pseudonymId) return null;
  return idBooklet || sameStudentName(booklet.studentName, bookletFromQr(qr).studentName) ? qr : null;
}

/** Two spellings of one name: case, spaces and commas aside. */
export function sameStudentName(a: string | undefined, b: string | undefined): boolean {
  const norm = (s: string | undefined) => (s ?? "").toLocaleLowerCase().replace(/[\s,]+/g, " ").trim();
  return norm(a) !== "" && norm(a) === norm(b);
}

function bookletFromQr(qr: QrResult): StudentBooklet {
  const parsed = parseStudentQr(qr.pseudonymId) || (qr.rawText ? parseStudentQr(qr.rawText) : null);
  return {
    pseudonymId: qr.pseudonymId,
    fallbackCode: (parsed ? parsed.displayName : null) || qr.fallbackCode || `F-${randomCode()}`,
    studentName: parsed?.displayName,
    studentNumber: parsed?.studentNumber,
    isUnmatched: false,
    pageRefs: [],
  };
}

/** What a page's QR codes say: the student (a sticker, or the ID in a personalised page code), its printed page number, whether the page code belongs to another exam, an ID no student has, and whether it is an extra sheet. */
export interface PageCodes {
  student: QrResult | null;
  /** The student came from the page code's sticker ID (the roster), not from a sticker. */
  fromId?: boolean;
  /** The payload of a name sticker on the page, if one was read. */
  sticker?: string;
  page?: number;
  /** The page number of this exam's code when no such page is printed (`isPrintedPage`) and no other code gave one. */
  unprintedPage?: number;
  foreign: boolean;
  unknownId?: string;
  /** The page carries the extra-sheet code (`EXM1:X`, issue #228); its student comes from the sticker. */
  extra?: boolean;
  /** The page code's version label (`pageCodeLabel`); absent for version A (issues #339, #348). */
  version?: string;
}

type CodesFound = { student: QrResult | null; fromId?: boolean; sticker?: string; page?: number; unprintedPage?: number; version?: string; foreign: boolean; unknownId?: string; extra: boolean };

/** Adds what one decoded QR text says to *found*. */
function readCode(text: string, tag: string, ids: ReadonlyMap<string, string>, found: CodesFound): void {
  // An extra sheet serves every exam: never foreign, and never mistaken for a name sticker.
  if (isExtraSheetCode(text)) {
    found.extra = true;
    return;
  }
  const code = parsePageCode(text);
  if (!code) {
    found.sticker ??= text;
    found.student ??= qrResultOf(text);
    return;
  }
  if (!codeMatchesExam(code, tag)) {
    found.foreign = true;
    return;
  }
  if (!isPrintedPage(code)) found.unprintedPage ??= code.page;
  else if (found.page === undefined) {
    found.page = code.page;
    found.version = code.version;
  }
  if (!code.id) return;
  const raw = ids.get(code.id);
  if (raw) {
    found.student = qrResultOf(raw);
    found.fromId = true;
  } else found.unknownId = code.id;
}

/** *ids* maps sticker IDs to the students' sticker payloads (`stickerIds`). */
export function classifyCodes(texts: readonly string[], tag: string, ids: ReadonlyMap<string, string> = new Map()): PageCodes {
  const found: CodesFound = { student: null, foreign: false, extra: false };
  for (const text of texts) readCode(text, tag, ids, found);
  const { student, fromId, sticker, page, unprintedPage, version, foreign, unknownId, extra } = found;
  const own = page !== undefined || unprintedPage !== undefined;
  return {
    student: foreign && !own ? null : student,
    ...(fromId ? { fromId } : {}),
    ...(sticker && !(foreign && !own) ? { sticker } : {}),
    page,
    ...(page === undefined && unprintedPage !== undefined ? { unprintedPage } : {}),
    ...(version ? { version } : {}),
    foreign: foreign && !own,
    ...(unknownId && !student ? { unknownId } : {}),
    ...(extra && !own ? { extra: true } : {}),
  };
}

/** The sticker ID of a payload, trimmed; null when it has none. */
export function stickerIdOf(raw: string | null | undefined): string | null {
  return parseStudentQr(raw)?.studentNumber?.trim() || null;
}

/** Sticker ID -> sticker payload of the exam's students, for personalised page codes; an ID two students share maps to neither and is listed in *shared*. */
export function stickerIds(students: readonly StudentRecord[]): { ids: Map<string, string>; shared: Set<string> } {
  const ids = new Map<string, string>();
  const shared = new Set<string>();
  for (const st of students) {
    const raw = stickerRawOf(st);
    const id = stickerIdOf(raw);
    if (!raw || !id) continue;
    if (ids.has(id) && ids.get(id) !== raw) shared.add(id);
    ids.set(id, raw);
  }
  for (const id of shared) ids.delete(id);
  return { ids, shared };
}

/** Sticker IDs learned from the stickers of one upload, for IDs the roster lacks (a ZIP import brings no students, legacy rows have no raw): an ID two different students' stickers claim is never learned. */
export class LearnedIds {
  private readonly learned = new Map<string, string>();
  private readonly ambiguous = new Set<string>();

  constructor(
    private readonly roster: ReadonlyMap<string, string>,
    private readonly shared: ReadonlySet<string>,
  ) {}

  /** Notes a sticker read on a page. */
  add(raw: string): void {
    const id = stickerIdOf(raw);
    if (!id || this.roster.has(id) || this.shared.has(id) || this.ambiguous.has(id)) return;
    const prev = this.learned.get(id);
    if (prev === undefined) this.learned.set(id, raw);
    else if (prev !== raw && !sameStudentName(parseStudentQr(prev)?.displayName, parseStudentQr(raw)?.displayName)) {
      this.learned.delete(id);
      this.ambiguous.add(id);
    }
  }

  /** True when *id* came from this upload's stickers, not the roster. */
  has(id: string): boolean {
    return this.learned.has(id);
  }

  /** Roster IDs plus the ones learned. */
  all(): Map<string, string> {
    return new Map([...this.learned, ...this.roster]);
  }
}

/** The order a booklet's pages are stored in: by printed page 1..n when pages carry codes (a placeholder for each one missing, n = the template's page count or the highest code seen), then pages scanned twice or without a readable code, in scan order. Without codes: scan order. Extra sheets (issue #228) always come last, in scan order. Every scanned page appears exactly once. */
export function bookletLayout(refs: readonly PdfPageRef[], templatePages = 0): { slots: (PdfPageRef | number)[]; extras: PdfPageRef[] } {
  if (!refs.some((r) => r.page !== undefined)) return { slots: refs.filter((r) => !r.extra), extras: refs.filter((r) => r.extra) };
  const last = Math.max(templatePages, ...refs.map((r) => r.page ?? 0));
  const byPage = new Map<number, PdfPageRef>();
  const extras: PdfPageRef[] = [];
  for (const ref of refs) {
    if (ref.page !== undefined && ref.page <= last && !byPage.has(ref.page)) byPage.set(ref.page, ref);
    else extras.push(ref);
  }
  const slots: (PdfPageRef | number)[] = [];
  for (let page = 1; page <= last; page++) slots.push(byPage.get(page) ?? page);
  // Exam pages that found no slot stay next to the exam, before the extra sheets.
  return { slots, extras: [...extras.filter((r) => !r.extra), ...extras.filter((r) => r.extra)] };
}

/** A booklet that holds no printed exam page belongs after the student's earlier scan (issue #228): extra sheets, or with *pageCodes* also loose paper with a sticker (without page codes every exam page looks like that). */
export function onlyExtraPaper(booklet: Pick<StudentBooklet, "pageRefs" | "isUnmatched">, pageCodes: boolean): boolean {
  return !booklet.isUnmatched && booklet.pageRefs.length > 0 && booklet.pageRefs.every((r) => r.extra || (pageCodes && r.page === undefined));
}

/** A page code beats a guess: an inferred page holding printed page *page* (other than *keep*) goes loose, so the read page takes the slot and is read by OMR. */
export function yieldInferred(refs: readonly PdfPageRef[], page: number, keep: PdfPageRef): void {
  for (const ref of refs) {
    if (ref === keep || !ref.inferred || ref.page !== page) continue;
    delete ref.page;
    delete ref.inferred;
  }
}

/** A back page whose code was not read takes the slot after its sheet's front: *prev* is the page scanned just before it in the same booklet and file, printed on an odd page n, slot n+1 is free and inside the exam (*templatePages*). Never an extra sheet, never an A3 half. Returns the inferred page or null. */
export function inferBackPage(booklet: Pick<StudentBooklet, "pageRefs">, ref: PdfPageRef, templatePages: number): number | null {
  if (ref.page !== undefined || ref.extra || ref.original) return null;
  const at = booklet.pageRefs.indexOf(ref);
  const prev = at > 0 ? booklet.pageRefs[at - 1] : undefined;
  if (prev?.page === undefined || prev.extra || prev.inferred || prev.original) return null;
  if (prev.doc !== ref.doc || prev.index !== ref.index - 1) return null;
  const next = prev.page + 1;
  if (prev.page % 2 === 0 || next > templatePages) return null;
  return booklet.pageRefs.some((r) => r.page === next) ? null : next;
}
