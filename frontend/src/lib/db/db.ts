/** Dexie IndexedDB instance, all BlindGrade local stores: exams, exercises, examExercises, students, submissions, auditLog (merged into .bgproj on export), exerciseResources. Only exam metadata and the exercise library are plaintext; student PII, scans, annotations and resources are ciphertext. */

import { browser } from '$app/env';
import Dexie, { type IndexableType, type Table } from 'dexie';
import type {
  GradeEntryRecord,
  GradeItemRecord,
  AuditEntry,
  CourseRecord,
  EnrolmentRecord,
  RosterStudentRecord,
  ExamExerciseRecord,
  ExamMcGroupRecord,
  ExamRecord,
  ExerciseRecord,
  ExerciseResourceRecord,
  ExerciseScoreRecord,
  CompiledPdfRecord,
  GradingReviewRecord,
  LocalTrashRecord,
  OmrTemplateRecord,
  ParticipationNoteRecord,
  QueuedRequest, SealedQueueRow,
  StudentRecord,
  SubmissionBlobRecord,
  SubmissionRecord,
  WorkspaceManifestRecord,
} from './schema';

/** The sealed fields a hybrid submission keeps in `submissionBlobs` (issue #414). */
export const SUBMISSION_BLOB_FIELDS = ['scanCt', 'scanIv', 'annotationCt', 'annotationIv'] as const;

/** Splits a whole stored submission into its `submissions` row (presence flags set) and its blob row (null without blob fields); bytes are copied as they are. */
export function splitSubmissionRow(row: SubmissionRecord): { meta: SubmissionRecord; blob: SubmissionBlobRecord | null } {
  const meta: SubmissionRecord = { ...row, hasScan: Boolean(row.scanCt), hasAnnotations: Boolean(row.annotationCt) };
  const blob: SubmissionBlobRecord = { id: row.id };
  for (const field of SUBMISSION_BLOB_FIELDS) {
    if (row[field] !== undefined) blob[field] = row[field];
    delete meta[field];
  }
  return { meta, blob: Object.keys(blob).length > 1 ? blob : null };
}

/** Rows per step of the v21 split: each may carry a multi-MB scan. */
const SPLIT_BATCH = 10;

export class BlindGradeDB extends Dexie {
  exams!: Table<ExamRecord>;
  exercises!: Table<ExerciseRecord>;
  examExercises!: Table<ExamExerciseRecord>;
  examMcGroups!: Table<ExamMcGroupRecord>;
  /** Pre-v12 student rows keyed by the raw id alone; v12 moves them to `examStudents`. Only rows it could not move stay here (quarantined, wiped with the vault). */
  students!: Table<Record<string, unknown>>;
  examStudents!: Table<StudentRecord>;
  submissions!: Table<SubmissionRecord>;
  /** Scans and annotation layers of `submissions`, one row per submission id (issue #414); read and written only through `submissionRows.ts`. */
  submissionBlobs!: Table<SubmissionBlobRecord>;
  exerciseScores!: Table<ExerciseScoreRecord>;
  gradingReviews!: Table<GradingReviewRecord>;
  compiledPdfs!: Table<CompiledPdfRecord>;
  exerciseResources!: Table<ExerciseResourceRecord>;
  auditLog!: Table<AuditEntry>;
  omrTemplates!: Table<OmrTemplateRecord>;
  workspace!: Table<WorkspaceManifestRecord>;
  /** Unsealed queue entries of older versions; only read, and emptied into `sealedQueue`. */
  offlineQueue!: Table<QueuedRequest>;
  sealedQueue!: Table<SealedQueueRow>;
  trash!: Table<LocalTrashRecord>;
  /** Hybrid mode only (issue #374): sealed course details, persistent students and enrolments. */
  courseDetails!: Table<CourseRecord>;
  rosterStudents!: Table<RosterStudentRecord>;
  courseEnrolments!: Table<EnrolmentRecord>;
  /** Hybrid mode only (issue #375): sealed grade items and grades. */
  gradeItems!: Table<GradeItemRecord>;
  gradeEntries!: Table<GradeEntryRecord>;
  /** Hybrid mode only (issue #389): sealed participation notes. */
  participationNotes!: Table<ParticipationNoteRecord>;

  constructor() {
    super('BlindGrade');

    this.version(1).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      auditLog: 'id, action, timestamp',
    });

    this.version(2).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
    });

    this.version(3).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, topicTag, name',
      examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
    });

    this.version(4).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, topicTag, name, exerciseGroupId, variantKey, isCurrent',
      examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
    });

    this.version(5).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent',
      examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
    });

    this.version(6).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent',
      examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex, mcGroupId',
      examMcGroups: 'id, examId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
    });

    // v7: adds omrTemplates (one per exam, keyed by examId) for MC auto-grading — captures bubble/fiducial rects extracted from a blank compile via pdfjs getAnnotations(). See docs/data_flow_and_security.md and the OMR plan.
    this.version(7).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent',
      examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex, mcGroupId',
      examMcGroups: 'id, examId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
      omrTemplates: 'id, examId',
    });

    // v8: adds exerciseResources — teacher-uploaded files (images, PDFs, data files) that an exercise's LaTeX references by flat filename. Bytes are encrypted; filename/mimeType/byteSize are plaintext index fields.
    this.version(8).stores({
      exams: 'id, teacherId, retentionUntil',
      exercises: 'id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent',
      examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex, mcGroupId',
      examMcGroups: 'id, examId, orderIndex',
      students: 'pseudonymId, examId, fallbackCode',
      submissions: 'id, examId, pseudonymHash',
      exerciseScores: 'id, submissionId, exerciseId',
      auditLog: 'id, action, timestamp',
      omrTemplates: 'id, examId',
      exerciseResources: 'id, exerciseId, [exerciseId+filename]',
    });

        // v9: drops the plaintext `fallbackCode` index from `students` and strips plaintext identity columns from every row (L17, docs/legal_audit_dsgvo.md: names sat unencrypted in IndexedDB). The strip never re-encrypts (`payloadCt` already holds the fields), so it needs no key and works while locked.
    this.version(9)
      .stores({
        exams: 'id, teacherId, retentionUntil',
        exercises: 'id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent',
        examExercises: '[examId+exerciseId], examId, exerciseId, orderIndex, mcGroupId',
        examMcGroups: 'id, examId, orderIndex',
        students: 'pseudonymId, examId',
        submissions: 'id, examId, pseudonymHash',
        exerciseScores: 'id, submissionId, exerciseId',
        auditLog: 'id, action, timestamp',
        omrTemplates: 'id, examId',
        exerciseResources: 'id, exerciseId, [exerciseId+filename]',
      })
      .upgrade((tx) =>
        tx
          .table('students')
          .toCollection()
          .modify((student: Record<string, unknown>) => {
            delete student.fallbackCode;
            delete student.studentName;
            delete student.studentNumber;
          }),
      );

    // v10: adds `workspace`, a single-row manifest stamping the storage mode and owner of everything else in this database (docs/dev/storage_modes.md). Not one of `vaultTables()`: wiping the data keeps the manifest, replacing the workspace rewrites it in the same transaction.
    this.version(10).stores({
      workspace: 'id',
    });

    // v11: the offline write queue, formerly in localStorage, whose quota scan uploads exceeded (F4).
    this.version(11).stores({
      offlineQueue: 'id, timestamp, workspaceId',
    });

    // v12 (issue #177): students keyed per exam, `[examId+pseudonymHmac]`, since Dexie cannot change a primary key in place; submissions rename `pseudonymHash`. No key exists during the upgrade, so rows keep their value at version 1 and the post-unlock re-key (services/pseudonymRekey.ts) finishes them.
    this.version(12)
      .stores({
        examStudents: '[examId+pseudonymHmac], examId',
        // `[examId+pseudonymVersion]` finds rows still to re-key without loading any scan bytes.
        submissions: 'id, examId, pseudonymHmac, [examId+pseudonymVersion]',
      })
      .upgrade(async (tx) => {
        const legacy = tx.table('students');
        const moved: Record<string, unknown>[] = [];
        const movedKeys: unknown[] = [];
        for (const row of (await legacy.toArray()) as Record<string, unknown>[]) {
          // A row that cannot be keyed stays behind rather than failing the whole upgrade.
          if (typeof row.examId !== 'string' || typeof row.pseudonymId !== 'string' || !row.pseudonymId) continue;
          const { pseudonymId, ...rest } = row;
          moved.push({ ...rest, pseudonymHmac: pseudonymId, pseudonymVersion: 1 });
          movedKeys.push(pseudonymId);
        }
        await tx.table('examStudents').bulkPut(moved);
        await legacy.bulkDelete(movedKeys as string[]);
        await tx
          .table('submissions')
          .toCollection()
          .modify((sub: Record<string, unknown>) => {
            if (sub.pseudonymHmac === undefined) sub.pseudonymHmac = sub.pseudonymHash ?? '';
            delete sub.pseudonymHash;
            sub.pseudonymVersion ??= 1;
          });
      });

    // v13 (issue #125): the browser's trash for hybrid results.
    this.version(13).stores({
      trash: 'id, groupId, purgeAfter',
    });

    // v14 (issue #226): grading review threads, one per submission.
    this.version(14).stores({
      gradingReviews: 'id, submissionId',
    });

    // v15 (issue #341): compiled PDFs kept across reloads, sealed.
    this.version(15).stores({
      compiledPdfs: 'slotKey, [lastAccess+sizeBytes]',
    });

    // v16/v17 (issues #339, #348): links are keyed per exam version. Dexie cannot change a primary key in place, so v16 drops the table and v17 recreates it; it is only a mirror of the server's links, refilled by the next exam load or sync (`loadExam.ts`, `examSync.ts`).
    this.version(16).stores({
      examExercises: null,
    });
    this.version(17).stores({
      examExercises: '[examId+versionId+exerciseId], examId, versionId, exerciseId, orderIndex, mcGroupId',
      examMcGroups: 'id, examId, versionId, orderIndex',
    });

    // v18 (issue #374): courses and persistent students, the home of hybrid mode's roster.
    this.version(18).stores({
      courseDetails: 'id',
      rosterStudents: 'id',
      courseEnrolments: 'id, courseId, studentId',
    });

    // v19 (issue #375): the gradebook, hybrid mode's home of grade items and grades.
    this.version(19).stores({
      gradeItems: 'id, courseId',
      gradeEntries: 'id, itemId, studentId',
    });

    // v20 (issue #389): participation notes, hybrid mode's home of the participation log.
    this.version(20).stores({
      participationNotes: 'id, courseId, studentId',
    });

    // v21 (issue #414): scans and annotation layers move to `submissionBlobs`, so list reads stop cloning every scan out of IndexedDB. Ciphertext moves as is, so no key is needed; a throw aborts the whole upgrade and leaves v20 untouched.
    this.version(21)
      .stores({
        submissionBlobs: 'id',
      })
      .upgrade(async (tx) => {
        const rows = tx.table('submissions');
        const blobs = tx.table('submissionBlobs');
        // One batch after another (each step chains the next), so a large browser never holds every scan at once.
        const moveFrom = async (after: IndexableType | undefined): Promise<void> => {
          const batch = (await (after === undefined ? rows.orderBy('id') : rows.where('id').above(after)).limit(SPLIT_BATCH).toArray()) as SubmissionRecord[];
          const last = batch.at(-1);
          if (!last) return;
          const split = batch.map(splitSubmissionRow);
          await Promise.all([blobs.bulkPut(split.flatMap((s) => (s.blob ? [s.blob] : []))), rows.bulkPut(split.map((s) => s.meta))]);
          return moveFrom(last.id);
        };
        await moveFrom(undefined);
      });

    // v22: queued writes rest sealed. A new table: a tab of an older version would send a sealed row without its body, and here it never sees one. Not in `vaultTables()`: a lock must not clear unsent work.
    this.version(22).stores({
      sealedQueue: 'id, timestamp, workspaceId',
    });
  }
}

/** Singleton DB instance — import this everywhere. */
export const db = (browser || typeof indexedDB !== 'undefined') ? new BlindGradeDB() : ({} as BlindGradeDB);

/** Every table that holds workspace data (everything but the `workspace` manifest). */
export function vaultTables(): Table[] {
  return [
    db.exams,
    db.exercises,
    db.examExercises,
    db.examMcGroups,
    db.students,
    db.examStudents,
    db.submissions,
    db.submissionBlobs,
    db.exerciseScores,
    db.gradingReviews,
    db.auditLog,
    db.omrTemplates,
    db.exerciseResources,
    db.trash,
    db.compiledPdfs,
    db.courseDetails,
    db.rosterStudents,
    db.courseEnrolments,
    db.gradeItems,
    db.gradeEntries,
    db.participationNotes,
  ];
}

/** Per-exam results that `hybrid` keeps only in this browser; moved and cleared exam by exam. */
export function examResultTables(): Table[] {
  return [db.examStudents, db.submissions, db.submissionBlobs, db.exerciseScores, db.gradingReviews];
}

/** Course data that `hybrid` keeps only in this browser (issues #374, #375, #389); moved and cleared as a whole. */
export function courseResultTables(): Table[] {
  return [db.courseDetails, db.rosterStudents, db.courseEnrolments, db.gradeItems, db.gradeEntries, db.participationNotes];
}

/** Every table whose rows exist only in this browser in `hybrid` (the browser trash aside): the one list for counting, moving and clearing local results. */
export function localResultTables(): Table[] {
  return [...examResultTables(), ...courseResultTables()];
}

/**
 * Clears every workspace data table in one transaction; the manifest is kept.
 * @throws when IndexedDB refuses: a silently half-cleared database is how server rows used to leak into
 * an all-local workspace, so callers must see the failure.
 */
export async function clearAllTables(keep: Table[] = []): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  if (!db.isOpen()) {
    await db.open();
  }
  const tables = vaultTables().filter((t) => !keep.includes(t));
  await db.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
  });
}
