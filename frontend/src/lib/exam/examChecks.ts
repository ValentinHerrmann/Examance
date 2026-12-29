import { compareCodeUnits } from '#lib/utils/compare';
import { printedDatum } from '#lib/utils/examLabel';
import type { ExamRecord, ExerciseRecord, StudentRecord } from '#lib/db/schema';
import { printSettingsOf, type PrintSettings } from '#lib/exam/printLayout';
import { hasSeveralVersions, versionsOf } from '#lib/exam/versions';

/** One tick the teacher set by hand: when, and the fingerprint of what it was set for (issue #212). */
export interface StepCheck {
    at: string;
    stamp: string;
}

/** What can be printed: plain exam copies, the QR sticker sheet, personalised copies (QR printed on), those of large-print students enlarged to A3 (issue #265), the solution. */
export const PRINT_JOBS = ['exam', 'qr', 'copies', 'copiesA3', 'solution'] as const;
export type PrintJobId = (typeof PRINT_JOBS)[number];

export type CopiesOrder = 'roster' | 'perVersion';

/** Hand-set print choices that do not shape the sheet: the solution only when wanted, and who arranges booklet pages. Plain copies with stickers vs personalised copies is the exam's `printMode` (issue #220). */
export interface PrintPlan {
    solution: boolean;
    /** Exams with several versions (issues #339, #348): personalised copies as one PDF in roster order (each student in their version) or one PDF per version; unset = roster. */
    copiesOrder?: CopiesOrder;
    /** Booklet exams (issue #220): Examance imposes A3 sheets, or the printer's booklet function gets one A4 file per copy; unset = impose. */
    booklet?: 'impose' | 'printer';
}
export const DEFAULT_PRINT_PLAN: PrintPlan = { solution: false };

/** How many of the printed students get large print: decides whether the A4 copies, the A3 copies or both are print jobs. */
export type LargePrint = 'none' | 'some' | 'all';
export function largePrintOf(students: readonly { largePrint?: boolean }[]): LargePrint {
    const large = students.filter((s) => s.largePrint).length;
    if (!large) return 'none';
    return large === students.length ? 'all' : 'some';
}

/** The print jobs of a plan and print mode, in print order. Personalised copies split into the A4 file and the A3 file of the large-print students; a file nobody is in is no job. */
export function printJobs(plan: PrintPlan | undefined, mode: 'stickers' | 'copies' = 'stickers', large: LargePrint = 'none'): PrintJobId[] {
    const p = plan ?? DEFAULT_PRINT_PLAN;
    const copies: PrintJobId[] = [...(large === 'all' ? [] : (['copies'] as const)), ...(large === 'none' ? [] : (['copiesA3'] as const))];
    return [...(mode === 'copies' ? copies : (['exam', 'qr'] as const)), ...(p.solution ? (['solution'] as const) : [])];
}

/** How the teacher checks the sure MC detections: every one, a share of random samples, or not at all. */
export type McSureMode = 'all' | 'sample' | 'none';
export const MC_SAMPLE_PERCENTS = [5, 10, 20, 30] as const;
export const MC_SAMPLE_DEFAULT = 10;

export interface McChecks {
    /** Unset = not chosen yet, counted like `all`. */
    mode?: McSureMode;
    samplePercent?: number;
    /** The last "mark all sure as reviewed": its `reviewedAt` stamp, so an undo touches exactly those rows. */
    bulk?: { at: string; count: number };
}

/** The ticks and choices of the Print and MC steps; only the teacher sets them, a compile or a page visit never does. */
export interface StepChecks {
    /** "Printed" ticks per job. */
    print?: Partial<Record<PrintJobId, StepCheck>>;
    printPlan?: PrintPlan;
    /** The stamp each job's PDF was last made for in Examance; its tick is only offered while that matches. */
    printMade?: Partial<Record<PrintJobId, string>>;
    mc?: McChecks;
}

/** Fast non-cryptographic fingerprint (cyrb53); it only has to notice a change. */
export function fingerprint(text: string): string {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const ch = text.codePointAt(i) ?? 0;
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The print settings as stamped: the scan-aid switches (issue #272) only when they differ from what the grading switch printed before, so older stamps stay as they were. */
function stampedPrint(exam: ExamRecord) {
    const { cutCorner, foldStrip, dottedFields, fontSize, ...rest } = printSettingsOf(exam);
    return { ...rest, ...(dottedFields ? { dottedFields } : {}), ...(fontSize === 10 ? {} : { fontSize }), ...(cutCorner === rest.digitalGrading ? {} : { cutCorner }), ...(foldStrip === rest.digitalGrading ? {} : { foldStrip }) };
}

const LEGACY_PRINT = JSON.stringify(stampedPrint({} as ExamRecord));

/** What the printed exam and solution depend on: the exam's content and layout fields and its exercises in order; pass every version's exercises (`allExercises`). */
export function contentStamp(exam: ExamRecord, exercises: ExerciseRecord[]): string {
    const e = exam;
    const print = stampedPrint(e);
    const head = [
        // The printed date line, so an exam whose minutes only moved out of the date text (migration 0067) keeps its stamp.
        e.title, e.testart, e.grade, e.klasse, e.durationMinutes || e.readingMinutes ? printedDatum(e) : e.datum, e.nr, e.fach, e.lehrernachname, e.infoText,
        // The 1 stands where the never-used `numVersions` was, so older stamps stay valid.
        // The first version's breaks where the exam's own stood (issues #339, #348), bound or not, so single-version stamps stay as they were.
        e.latexPreamble, e.latexTemplate, 1, versionsOf(e)[0].pageBreaks ?? null, e.nameLine,
        e.mcCorrectionHint, e.extraNotes,
        // With several versions every version's date and breaks, so a change in any of them outdates the ticks.
        ...(hasSeveralVersions(e) ? [versionsOf(e).map((v) => [v.label, v.datum ?? null, v.pageBreaks ?? null])] : []),
        // Only when set, so stamps of exams without an override (all older ones) stay as they were.
        ...(e.course ? [e.course] : []),
        // Only when they differ from the old layout, so stamps of older exams stay as they were.
        ...(JSON.stringify(print) === LEGACY_PRINT ? [] : [print]),
        // Only when on (#470), so older stamps stay as they were.
        ...(e.latexTitles ? ['latexTitles'] : []),
    ];
    // The version only with several versions, so single-version stamps stay as they were.
    const several = hasSeveralVersions(e);
    const body = exercises.map((x) => [x.id, x.version, x.orderIndex, x.mcGroupId, x.subIndex, x.maxPoints, x.latexBody, ...(several ? [x.versionId ?? null] : []), ...(x.latexTitle ? ['latexTitle'] : [])]);
    return fingerprint(JSON.stringify([head, body]));
}

/** What the QR stickers, copies and key slips depend on: the exam's students, their names and what is printed with them (time extension, large print). */
export function studentsStamp(students: StudentRecord[], baseMinutes?: number | null): string {
    const rows = students.map((s) => JSON.stringify([s.pseudonymHmac, s.studentName ?? '', s.studentNumber ?? '', ...(s.timeExtension ? [s.timeExtension.value, s.timeExtension.unit] : []), ...(s.largePrint ? ['A3'] : []), ...(s.versionId ? ['v', s.versionId] : [])]));
    rows.sort(compareCodeUnits);
    // A share prints its minutes, so it follows working and reading time.
    if (baseMinutes && students.some((s) => s.timeExtension?.unit === '%')) rows.push(String(baseMinutes));
    return fingerprint(rows.join('\n'));
}

export type PrintStamps = Record<PrintJobId, string>;

/** The exam and solution follow the content, the sticker sheet the student list (and the content too while later sheets get sticker spots: their count follows the pages), personalised copies both. */
export function printStamps(content: string, students: string, print?: Pick<PrintSettings, 'mode' | 'stickerSpots'>): PrintStamps {
    const spots = print?.mode === 'stickers' && print.stickerSpots !== 'cover';
    const copies = fingerprint(`${content}:${students}`);
    return { exam: content, solution: content, qr: spots ? fingerprint(`${students}:${content}`) : students, copies, copiesA3: copies };
}

/** A tick counts only while the content it was set for is unchanged. */
export function printCheckValid(checks: StepChecks | null | undefined, id: PrintJobId, stamps: PrintStamps): boolean {
    const c = checks?.print?.[id];
    return !!c && c.stamp === stamps[id];
}

/** Ticked once, then the content changed: shown as "changed since", counted as open. */
export function printCheckChanged(checks: StepChecks | null | undefined, id: PrintJobId, stamps: PrintStamps): boolean {
    const c = checks?.print?.[id];
    return !!c && c.stamp !== stamps[id];
}

/** The job's PDF was made in Examance for the current content. */
export function printMadeValid(checks: StepChecks | null | undefined, id: PrintJobId, stamps: PrintStamps): boolean {
    return checks?.printMade?.[id] === stamps[id];
}

/** Sidebar status of the Print step: valid ticks over the jobs of the plan; `ready` while every job not ticked yet has its file made for the current content. */
export function printStatus(checks: StepChecks | null | undefined, stamps: PrintStamps, mode: 'stickers' | 'copies' = 'stickers', large: LargePrint = 'none'): { count: number; total: number; done: boolean; ready?: boolean } {
    const jobs = printJobs(checks?.printPlan, mode, large);
    const count = jobs.filter((id) => printCheckValid(checks, id, stamps)).length;
    const done = count === jobs.length;
    const ready = !done && jobs.every((id) => printCheckValid(checks, id, stamps) || printMadeValid(checks, id, stamps));
    return { count, total: jobs.length, done, ...(ready ? { ready } : {}) };
}

/** The checks with one print tick set or cleared. */
export function withPrintCheck(checks: StepChecks | null | undefined, id: PrintJobId, stamp: string | null): StepChecks {
    const print = { ...checks?.print };
    if (stamp === null) delete print[id];
    else print[id] = { at: new Date().toISOString(), stamp };
    return { ...checks, print };
}

/** The checks with a job's PDF recorded as made for `stamp`. */
export function withPrintMade(checks: StepChecks | null | undefined, id: PrintJobId, stamp: string): StepChecks {
    return { ...checks, printMade: { ...checks?.printMade, [id]: stamp } };
}

/** The checks without the "made" marks of `ids`: their files no longer fit. */
export function withoutPrintMade(checks: StepChecks | null | undefined, ids: readonly PrintJobId[]): StepChecks {
    const printMade = { ...checks?.printMade };
    for (const id of ids) delete printMade[id];
    return { ...checks, printMade };
}

/** The checks with a new plan; other page arranging or copies order means other files, so those made before no longer count. */
export function withPrintPlan(checks: StepChecks | null | undefined, plan: PrintPlan): StepChecks {
    const old = checks?.printPlan;
    const arranged = (old?.booklet ?? 'impose') !== (plan.booklet ?? 'impose');
    const ordered = (old?.copiesOrder ?? 'roster') !== (plan.copiesOrder ?? 'roster');
    if (!arranged && !ordered) return { ...checks, printPlan: plan };
    return { ...withoutPrintMade(checks, arranged ? ['copies', 'copiesA3', 'exam'] : ['copies', 'copiesA3']), printPlan: plan };
}

/** How many sure detections the chosen mode wants looked at. */
export function mcSureTarget(sureTotal: number, mc: McChecks | undefined): number {
    if (mc?.mode === 'none') return 0;
    if (mc?.mode === 'sample') return Math.min(sureTotal, Math.ceil((sureTotal * (mc.samplePercent ?? MC_SAMPLE_DEFAULT)) / 100));
    return sureTotal;
}

/** Sidebar status of the MC step: open uncertain/failed items first, then the sure ones looked at against the mode's target. */
export function mcStatus(
    summary: { open: number; sureTotal: number; sureReviewed: number },
    checks: StepChecks | null | undefined,
): { count: number; total?: number; done: boolean } {
    if (summary.open > 0) return { count: summary.open, done: false };
    const target = mcSureTarget(summary.sureTotal, checks?.mc);
    if (summary.sureReviewed >= target) return { count: 0, done: true };
    return { count: summary.sureReviewed, total: target, done: false };
}

/** The checks with the MC part changed (mode, sample share or bulk marker). */
export function withMcChecks(checks: StepChecks | null | undefined, patch: Partial<McChecks>): StepChecks {
    const mc: McChecks = { ...checks?.mc, ...patch };
    for (const k of Object.keys(mc) as (keyof McChecks)[]) if (mc[k] === undefined) delete mc[k];
    return { ...checks, mc };
}

function mcField(raw: Record<string, unknown> | undefined): McChecks {
    const mc: McChecks = {};
    if (raw?.mode === 'all' || raw?.mode === 'sample' || raw?.mode === 'none') mc.mode = raw.mode;
    if (typeof raw?.samplePercent === 'number' && raw.samplePercent > 0 && raw.samplePercent <= 100) mc.samplePercent = raw.samplePercent;
    const bulk = raw?.bulk as { at?: unknown; count?: unknown } | undefined;
    if (bulk && typeof bulk.at === 'string' && typeof bulk.count === 'number') mc.bulk = { at: bulk.at, count: bulk.count };
    return mc;
}

function checkField(value: unknown): StepCheck | undefined {
    const v = value as Partial<StepCheck> | null;
    return v && typeof v.at === 'string' && typeof v.stamp === 'string' ? { at: v.at, stamp: v.stamp } : undefined;
}

/** Accepts the stored JSON of any shape; undefined stays undefined (unknown), junk becomes empty checks. */
export function stepChecksField(value: unknown): StepChecks | undefined {
    if (value === undefined) return undefined;
    const raw = (value && typeof value === 'object' ? value : {}) as {
        print?: Record<string, unknown>;
        printPlan?: Partial<PrintPlan>;
        printMade?: Record<string, unknown>;
        mc?: Record<string, unknown>;
    };
    const print: StepChecks['print'] = {};
    const printMade: StepChecks['printMade'] = {};
    for (const id of PRINT_JOBS) {
        const c = checkField(raw.print?.[id]);
        if (c) print[id] = c;
        const made = raw.printMade?.[id];
        if (typeof made === 'string') printMade[id] = made;
    }
    const plan = raw.printPlan;
    const booklet = plan?.booklet === 'impose' || plan?.booklet === 'printer' ? { booklet: plan.booklet } : {};
    const copiesOrder = plan?.copiesOrder === 'roster' || plan?.copiesOrder === 'perVersion' ? { copiesOrder: plan.copiesOrder } : {};
    const printPlan: PrintPlan | undefined = plan && typeof plan === 'object' ? { solution: plan.solution === true, ...booklet, ...copiesOrder } : undefined;
    return { print, ...(printPlan ? { printPlan } : {}), printMade, mc: mcField(raw.mc) };
}
