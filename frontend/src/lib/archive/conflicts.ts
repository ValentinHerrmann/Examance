/** Import conflict detection and resolution before anything is written: keep existing, import as a copy, or (results only) take the archive's. No copies for students/submissions (duplicate pseudonym = data-protection problem); no "take" for exams, exercises and MC groups, whose create-only POST turned it into a hidden duplicate (issue #145). */

import { db } from '#lib/db/db';
import { examRepository } from '#lib/repositories/examRepository';
import { exerciseRepository } from '#lib/repositories/exerciseRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { remapPageBreaks } from '#lib/exam/pageBreaks';
import { remapVersions, versionsOf, versionsSummary } from '#lib/exam/versions';
import { compareCodeUnits } from '#lib/utils/compare';
import { joinKey } from '#lib/crypto/pseudonymKey';
import type { ExamRecord, ExerciseRecord, ExtraNotes, StudentRecord } from '#lib/db/schema';
import { archiveKeyId, archivedJoinKey, archivedPseudonym, type ArchivedRow } from './pseudonyms';
import { printSettingsOf } from '#lib/exam/printLayout';
import type { ArchivePayload, ArchiveRow } from './format';

export type ConflictKind = 'exam' | 'exercise' | 'mcGroup' | 'student' | 'submission';
export type ConflictChoice = 'keep-existing' | 'take-imported' | 'import-as-copy';

export interface ConflictField {
  /** Suffix under `storagePolicy.conflict.field.*`. */
  key: string;
  existing: string | null;
  imported: string | null;
  differs: boolean;
}

export interface ArchiveConflict {
  kind: ConflictKind;
  id: string;
  title: string;
  fields: ConflictField[];
  /** A long text worth showing in full (LaTeX body, preamble). */
  textDiff?: { existing: string; imported: string };
  allowCopy: boolean;
  /** Whether the archive's version can overwrite in place (results upsert by id; exams and exercises cannot). */
  allowTake: boolean;
}

export interface ConflictDecision {
  id: string;
  kind: ConflictKind;
  choice: ConflictChoice;
}

export type DecisionMap = Map<string, ConflictDecision>;

/** A stored or archived row as the scan reads it: the id and links it follows, every other field compared as stored. */
interface Row extends ArchivedRow {
  id: string;
  exerciseId?: string;
  submissionId?: string;
  mcGroupId?: string;
}
/** Archived exams and exercises carry their record's fields; stored ones are those records. */
const asExam = (r: Row) => r as unknown as ExamRecord;
const asExercise = (r: Row) => r as unknown as ExerciseRecord;
/** A label field, when it holds text. */
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The tables `applyResolutions` rewrites, as arrays; the rest of the payload passes through. */
export type ResolvedPayload = ArchivePayload & Record<'exams' | 'exercises' | 'examMcGroups' | 'students' | 'submissions' | 'exerciseResources' | 'examLogos' | 'exerciseExams' | 'exerciseScores' | 'gradingReviews', ArchiveRow[]> & { gradeItems?: ArchiveRow[] };
type Accessors = Record<string, (row: Row) => unknown>;

/** Accessors that read a field of the same name. */
const props = (...keys: string[]): Accessors =>
  Object.fromEntries(keys.map((k) => [k, (row: Row) => row[k]]));

interface KindSpec {
  kind: ConflictKind;
  payloadKey: string;
  id: (row: Row) => string;
  title: (row: Row) => string;
  fields: Accessors;
  text?: (row: Row) => string;
  /** Fields an import file may leave out (ZIP exports carry no retention date); absent there is no difference. */
  optional?: string[];
  allowCopy: boolean;
  allowTake: boolean;
  /** What the target store already holds, for the rows the archive brings. */
  existing: (rows: Row[], key: CryptoKey | null, ownExamIds: Set<string>) => Promise<object[]>;
  /** How an archived row and a stored row are matched, when `id` cannot be compared directly (keyed pseudonyms differ per account). */
  matchKey?: (row: Row, side: 'existing' | 'incoming', sameAccount: boolean) => Promise<string>;
}

/** Students and submissions are scoped per exam, so they are loaded per exam, and only for exams this account owns: another account's exam cannot hold this account's results, and asking the server about it answers 401 (which used to raise an error pop-up and a token refresh per exam). */
async function perExam(
  rows: Row[],
  ownExamIds: Set<string>,
  load: (examId: string) => Promise<object[]>
): Promise<object[]> {
  const examIds = [...new Set(rows.map((r) => r.examId))].filter((id): id is string => !!id && ownExamIds.has(id));
  return (await Promise.all(examIds.map(load))).flat();
}

/** The writing space (issues #156, #228) as one comparable line; null when never set. */
function extraNotesSummary(notes: ExtraNotes | null | undefined): string | null {
  if (!notes) return null;
  const line = notes.fill === false ? String(notes.title) : `${notes.title} · ${notes.minHeightCm}–${notes.maxHeightCm} cm`;
  return notes.description ? `${line} · ${notes.description}` : line;
}


/** The versions shown as labels, dates and break counts, compared by the break ids: a moved break with the same count is still a change. */
function versionsKeyed(exam: ExamRecord): Keyed {
  const key = versionsOf(exam).map((v) => [v.label, v.datum ?? null, [...(v.pageBreaks ?? [])].map(String).sort(compareCodeUnits)]);
  return { shown: versionsSummary(exam), key: JSON.stringify(key) };
}

const SPECS: KindSpec[] = [
  {
    kind: 'exam',
    payloadKey: 'exams',
    id: (r) => r.id,
    title: (r) => asExam(r).title || r.id,
    fields: {
      ...props('title', 'testart', 'fach', 'topic', 'grade', 'klasse', 'course', 'datum', 'nr', 'retentionUntil'),
      gradingKey: (r) => asExam(r).gradingKey?.preset,
      // Layout switches travel with the exam; without them a layout-only change counted as "identical" and was dropped.
      nameLine: (r) => r.nameLine === true,
      mcCorrectionHint: (r) => r.mcCorrectionHint === true,
      latexTitles: (r) => r.latexTitles === true,
      printLayout: (r) => JSON.stringify(printSettingsOf(asExam(r))),
      extraNotes: (r) => extraNotesSummary(asExam(r).extraNotes),
      // Labels, dates and page breaks of the groups and retakes (issues #339, #348).
      versions: (r) => versionsKeyed(asExam(r)),
    },
    text: (r) => asExam(r).latexPreamble ?? '',
    optional: ['retentionUntil'],
    allowCopy: true,
    allowTake: false,
    existing: (_rows, key) => examRepository.getAll(key),
  },
  {
    kind: 'exercise',
    payloadKey: 'exercises',
    id: (r) => r.id,
    title: (r) => asExercise(r).name || asExercise(r).title || r.id,
    fields: {
      ...props(
        'name', 'title', 'version', 'variantKey', 'maxPoints', 'questionType', 'penalty',
        'options', 'correctAnswers'
      ),
      latexTitle: (r) => r.latexTitle === true,
    },
    text: (r) => asExercise(r).latexBody ?? '',
    allowCopy: true,
    allowTake: false,
    existing: (_rows, key) => exerciseRepository.getAll(key),
  },
  {
    kind: 'mcGroup',
    payloadKey: 'examMcGroups',
    id: (r) => r.id,
    title: (r) => text(r.title) || r.id,
    fields: props('title', 'scoringText'),
    allowCopy: true,
    allowTake: false,
    existing: () => db.examMcGroups.toArray(),
  },
  {
    kind: 'student',
    payloadKey: 'students',
    // Archived identity (per exam since issue #177); matched on the keyed value below.
    id: (r) => `${r.examId}:${archivedPseudonym(r).value}`,
    title: (r) => text(r.studentName) || text(r.fallbackCode) || archivedPseudonym(r).value.slice(0, 8),
    fields: props('studentName', 'studentNumber', 'email', 'fallbackCode'),
    allowCopy: false,
    allowTake: true,
    existing: (rows, key, own) => perExam(rows, own, (id) => studentRepository.getByExamId(id, key)),
    matchKey: async (r, side, sameAccount) =>
      `${r.examId}:${side === 'existing' ? await joinKey(r as unknown as StudentRecord) : (await archivedJoinKey(r, r.examId ?? '', sameAccount)).key}`,
  },
  {
    kind: 'submission',
    payloadKey: 'submissions',
    id: (r) => r.id,
    title: (r) => String(r.pseudonymHmac ?? r.pseudonymHash ?? r.id).slice(0, 8),
    fields: {
      ...props('totalScore', 'createdAt'),
      // `scanCt`/`annotationCt` exist only on a full fetch; `hasScan`/`hasAnnotations` are the list endpoint's cheap flags and stay accurate without the bytes (see submissionRepository `includeScans`). Archived submissions carry the decrypted bytes (`scanBytes`/`annotationBytes`) instead.
      hasScan: (r) => Boolean(r.scanCt) || Boolean(r.scanBytes) || Boolean(r.hasScan),
      hasAnnotations: (r) => Boolean(r.annotationCt) || Boolean(r.annotationBytes) || Boolean(r.hasAnnotations),
    },
    allowCopy: false,
    allowTake: true,
    existing: (rows, key, own) => perExam(rows, own, (id) => submissionRepository.getByExamId(id, key)),
  },
];

/** A field shown one way but compared by `key`: page break ids mean nothing to a teacher, their count does. */
interface Keyed {
  shown: string | null;
  key: string;
}
const isKeyed = (v: unknown): v is Keyed => typeof v === 'object' && v !== null && 'key' in v && 'shown' in v;

function display(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? '✓' : '✗';
  return String(value as string | number | bigint);
}

function compare(spec: KindSpec, current: Row, incoming: Row): ArchiveConflict | null {
  const fields = Object.entries(spec.fields).map(([key, read]) => {
    const [a, b] = [read(current), read(incoming)];
    const existing = isKeyed(a) ? a.shown : display(a);
    const imported = isKeyed(b) ? b.shown : display(b);
    const differs =
      isKeyed(a) && isKeyed(b) ? a.key !== b.key : existing !== imported && !(imported === null && spec.optional?.includes(key));
    return { key, existing, imported, differs };
  });
  const textDiff = spec.text && { existing: spec.text(current), imported: spec.text(incoming) };
  const identical =
    fields.every((f) => !f.differs) && (!textDiff || textDiff.existing === textDiff.imported);
  if (identical) return null;
  return {
    kind: spec.kind,
    id: spec.id(incoming),
    title: spec.title(incoming),
    fields,
    textDiff,
    allowCopy: spec.allowCopy,
    allowTake: spec.allowTake,
  };
}

export interface ConflictScan {
  conflicts: ArchiveConflict[];
  identicalCount: number;
  /** Records the target store already holds unchanged, per kind; the import skips them. */
  identical: { kind: ConflictKind; id: string }[];
  /** Exams this account owns (results of other exams cannot conflict). */
  ownExamIds: Set<string>;
}

type KindScan = { conflicts: ArchiveConflict[]; identical: { kind: ConflictKind; id: string }[] };

/** One kind's collisions between the archive's rows and the stored ones. */
async function scanKind(spec: KindSpec, rows: Row[], key: CryptoKey | null, ownExamIds: Set<string>, sameAccount: boolean): Promise<KindScan> {
  const out: KindScan = { conflicts: [], identical: [] };
  if (rows.length === 0) return out;
  const match = spec.matchKey ?? ((r: Row) => Promise.resolve(spec.id(r)));
  // Stored records are read field by field, like archived rows.
  const stored = (await spec.existing(rows, key, ownExamIds)) as Row[];
  const storedKeys = await Promise.all(stored.map((r) => match(r, 'existing', sameAccount)));
  const existing = new Map(storedKeys.map((k, i) => [k, stored[i]]));
  const incomingKeys = await Promise.all(rows.map((r) => match(r, 'incoming', sameAccount)));
  rows.forEach((incoming, i) => {
    const current = existing.get(incomingKeys[i]);
    if (!current) return;
    const conflict = compare(spec, current, incoming);
    if (conflict) out.conflicts.push(conflict);
    else out.identical.push({ kind: spec.kind, id: spec.id(incoming) });
  });
  return out;
}

/** Compares an archive against what the target store holds (via the repositories, so it asks the store the import writes to). Identical collisions are not returned as conflicts; they are listed so the import skips them instead of writing a duplicate. */
export async function detectConflicts(payload: ArchivePayload, key: CryptoKey | null): Promise<ConflictScan> {
  const ownExamIds = new Set((await examRepository.getAll(key)).map((e) => e.id));
  const sameAccount = payload.keyId === archiveKeyId();
  // Kinds are independent reads; the results keep the SPECS order.
  const scans = await Promise.all(
    SPECS.map((spec) => scanKind(spec, (payload[spec.payloadKey] ?? []) as Row[], key, ownExamIds, sameAccount))
  );
  const conflicts = scans.flatMap((s) => s.conflicts);
  const identical = scans.flatMap((s) => s.identical);
  return { conflicts, identicalCount: identical.length, identical, ownExamIds };
}

/** Every conflict gets `choice`; a copy or take falls back to keep where that kind does not allow it. */
export function applyToAll(
  conflicts: ArchiveConflict[],
  choice: ConflictChoice,
  existing: DecisionMap = new Map()
): DecisionMap {
  const decisions = new Map(existing);
  for (const c of conflicts) {
    const allowed =
      choice === 'keep-existing' || (choice === 'import-as-copy' ? c.allowCopy : c.allowTake);
    const effective = allowed ? choice : 'keep-existing';
    decisions.set(c.id, { id: c.id, kind: c.kind, choice: effective });
  }
  return decisions;
}

/** Annotation strokes name their exercise; a copied exercise's strokes must follow its new id. */
function remapStrokeExercises(bytes: unknown, idMap: Map<string, string>): unknown {
  if (!(bytes instanceof Uint8Array) || idMap.size === 0) return bytes;
  try {
    const strokes = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(strokes)) return bytes;
    const next = strokes.map((st) => (st?.exerciseId && idMap.has(st.exerciseId) ? { ...st, exerciseId: idMap.get(st.exerciseId) } : st));
    return new TextEncoder().encode(JSON.stringify(next));
  } catch {
    return bytes; // Not stroke JSON: leave it exactly as archived.
  }
}

/** Rewrites the payload per the decisions: kept records dropped, copies get one fresh id that every reference follows. Loosely typed on purpose: the archive may carry unknown fields that must round-trip. */
export function applyResolutions(
  payload: ArchivePayload,
  decisions: DecisionMap,
  identical: { id: string }[] = []
): { payload: ResolvedPayload; idMap: Map<string, string>; skipped: Set<string> } {
  const idMap = new Map<string, string>();
  // Identical records are already there: writing them again only produced 409s and duplicates.
  const skipped = new Set<string>(identical.map((r) => r.id));
  for (const d of decisions.values()) {
    if (d.choice === 'keep-existing') skipped.add(d.id);
    if (d.choice === 'import-as-copy') idMap.set(d.id, crypto.randomUUID());
  }

  const remap = (id: string | undefined) => (id && idMap.get(id)) || id;
  const submissionIdMap = new Map<string, string>();
  const freshSubmissionId = (id: string) => {
    const fresh = crypto.randomUUID();
    submissionIdMap.set(id, fresh);
    return fresh;
  };
  const isSkipped = (id: string | undefined) => id !== undefined && skipped.has(id);
  const rows = (key: string) => (payload[key] ?? []) as Row[];
  const rewrite = (key: string, idOf: (r: Row) => string | undefined, patch: (r: Row) => ArchiveRow) =>
    rows(key).filter((r) => !isSkipped(idOf(r))).map((r) => ({ ...r, ...patch(r) }));

  const next = {
    ...payload,
    // Page breaks name exercises / MC groups, which a copy gives fresh ids.
    exams: rewrite('exams', (r) => r.id, (r) => ({ id: remap(r.id), pageBreaks: remapPageBreaks(asExam(r).pageBreaks, idMap), versions: remapVersions(asExam(r).versions, idMap, idMap) })),
    exercises: rewrite('exercises', (r) => r.id, (r) => ({ id: remap(r.id), examId: remap(r.examId) })),
    examMcGroups: rewrite('examMcGroups', (r) => r.id, (r) => ({ id: remap(r.id), examId: remap(r.examId) })),
    // `keyedExamId` remembers the exam a pseudonym was keyed for, so a copy is re-keyed, not kept (issue #177).
    students: rewrite('students', (r) => `${r.examId}:${archivedPseudonym(r).value}`, (r) => ({
      examId: remap(r.examId),
      keyedExamId: r.keyedExamId ?? r.examId,
    })),
    // A copied exam's submissions get fresh ids too: under their archived ids they would overwrite (or 409 on) the original exam's rows (issue #453).
    submissions: rewrite('submissions', (r) => r.id, (r) => ({
      id: r.examId && idMap.has(r.examId) ? freshSubmissionId(r.id) : r.id,
      examId: remap(r.examId),
      keyedExamId: r.keyedExamId ?? r.examId,
      annotationBytes: remapStrokeExercises(r.annotationBytes, idMap),
    })),
    // Files follow their exercise: a kept or identical one keeps its own, a copy takes the archived ones.
    exerciseResources: rewrite('exerciseResources', (r) => r.exerciseId, (r) => ({ exerciseId: remap(r.exerciseId) })),
    // The logo is part of its exam: a kept exam keeps its own, a copy takes the archived one.
    examLogos: rewrite('examLogos', (r) => r.examId, (r) => ({ examId: remap(r.examId) })),
    // A kept exam keeps its own links. A kept exercise is still linked: the importer reuses the existing exercise instead of dropping the link (`serverImport.ts`).
    exerciseExams: rows('exerciseExams')
      .filter((j) => !isSkipped(j.examId))
      .map((j) => ({
        ...j,
        examId: remap(j.examId),
        exerciseId: remap(j.exerciseId),
        mcGroupId: remap(j.mcGroupId),
      })),
  };

  // Scores follow their submission: a kept submission keeps its own scores. A re-id'd submission's scores and review get fresh row ids, which are global keys too.
  const importedSubmissions = new Set(rows('submissions').filter((s) => !skipped.has(s.id)).map((s) => s.id));
  const followSubmission = (r: Row) => {
    const fresh = r.submissionId && submissionIdMap.get(r.submissionId);
    return fresh ? { ...r, id: crypto.randomUUID(), submissionId: fresh } : r;
  };
  const isImported = (id: string | undefined) => id !== undefined && importedSubmissions.has(id);
  const exerciseScores = rows('exerciseScores')
    .filter((sc) => isImported(sc.submissionId))
    .map((sc) => ({ ...followSubmission(sc), exerciseId: remap(sc.exerciseId) }));

  // A copied exam's gradebook settings follow the copy; the original keeps its own.
  const gradeItems = Array.isArray(payload.gradeItems) ? { gradeItems: rows('gradeItems').map((i) => (i.examId ? { ...i, examId: remap(i.examId) } : i)) } : {};

  const gradingReviews = rows('gradingReviews').filter((r) => isImported(r.submissionId)).map(followSubmission);

  return { payload: { ...next, exerciseScores, ...gradeItems, gradingReviews }, idMap, skipped };
}
