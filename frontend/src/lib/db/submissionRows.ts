/** Hybrid submissions as stored across `submissions` and `submissionBlobs` (issue #414): the one place that reads, writes and deletes both, always in one transaction, so a scan never loses or outlives its row. */
import { db, splitSubmissionRow } from './db';
import type { SubmissionRecord } from './schema';

/** Which sealed parts a read joins from `submissionBlobs`; none (the default) keeps a list read off the blob table. */
export interface BlobParts {
  scans?: boolean;
  annotations?: boolean;
}

/** Everything a single-record read, a move or a trash capture needs. */
export const ALL_BLOB_PARTS: BlobParts = { scans: true, annotations: true };

/** Every table a submission's stored row spans; any transaction that writes submissions must cover all of them. */
export function submissionTables() {
  return [db.submissions, db.submissionBlobs];
}

/** Presence flags as stored; a row from before the flags falls back to its own bytes. */
function withFlags(row: SubmissionRecord): SubmissionRecord {
  return { ...row, hasScan: row.hasScan ?? Boolean(row.scanCt), hasAnnotations: row.hasAnnotations ?? Boolean(row.annotationCt) };
}

/** Joins the asked parts onto stored rows with one bulk read; without parts no blob is read. */
async function joinBlobs(rows: SubmissionRecord[], parts: BlobParts): Promise<SubmissionRecord[]> {
  if (!parts.scans && !parts.annotations) return rows.map(withFlags);
  const blobs = await db.submissionBlobs.bulkGet(rows.map((row) => row.id));
  return rows.map((row, i) => {
    const joined = withFlags(row);
    const blob = blobs[i];
    if (!blob) return joined;
    if (parts.scans) {
      if (blob.scanCt !== undefined) joined.scanCt = blob.scanCt;
      if (blob.scanIv !== undefined) joined.scanIv = blob.scanIv;
    }
    if (parts.annotations) {
      if (blob.annotationCt !== undefined) joined.annotationCt = blob.annotationCt;
      if (blob.annotationIv !== undefined) joined.annotationIv = blob.annotationIv;
    }
    return joined;
  });
}

/** One stored (still sealed) submission with its scan and annotations, or undefined. */
export async function getSubmissionRow(id: string, parts: BlobParts = ALL_BLOB_PARTS): Promise<SubmissionRecord | undefined> {
  return db.transaction('r', submissionTables(), async () => {
    const row = await db.submissions.get(id);
    return row ? (await joinBlobs([row], parts))[0] : undefined;
  });
}

/** Stored (still sealed) submissions of one exam, or of all exams without `examId`; blobs only for the asked parts. */
export async function getSubmissionRows(examId: string | null, parts: BlobParts = {}): Promise<SubmissionRecord[]> {
  return db.transaction('r', submissionTables(), async () => {
    const rows = examId === null ? await db.submissions.toArray() : await db.submissions.where('examId').equals(examId).toArray();
    return joinBlobs(rows, parts);
  });
}

/** A stored row read without its blobs: its flags name bytes it does not carry. */
function lacksJoinedBlobs(row: SubmissionRecord): boolean {
  return (row.hasScan === true && !row.scanCt) || (row.hasAnnotations === true && !row.annotationCt);
}

/**
 * Writes whole stored submissions: like the former single-row put, a row without blob fields has no scan and no annotations afterwards.
 * @throws for a row read without its blobs (flags set, bytes missing): writing it would erase them.
 */
export async function putSubmissionRows(rows: SubmissionRecord[]): Promise<void> {
  if (rows.length === 0) return;
  if (rows.some(lacksJoinedBlobs)) throw new Error('Refusing to write a submission read without its scan or annotations.');
  const split = rows.map(splitSubmissionRow);
  await db.transaction('rw', submissionTables(), async () => {
    await db.submissions.bulkPut(split.map((s) => s.meta));
    await db.submissionBlobs.bulkPut(split.flatMap((s) => (s.blob ? [s.blob] : [])));
    await db.submissionBlobs.bulkDelete(split.flatMap((s) => (s.blob ? [] : [s.meta.id])));
  });
}

/** Deletes submissions with their blobs. */
export async function deleteSubmissionRows(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.transaction('rw', submissionTables(), async () => {
    await db.submissions.bulkDelete(ids);
    await db.submissionBlobs.bulkDelete(ids);
  });
}
