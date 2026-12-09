import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';

import { BlindGradeDB } from '../src/lib/db/db';

// The schema as v20 left it: the upgrade must start from exactly what a browser holds today.
const V20_STORES = {
  exams: 'id, teacherId, retentionUntil',
  exercises: 'id, examId, topicTag, grade, subject, name, exerciseGroupId, variantKey, isCurrent',
  examExercises: '[examId+versionId+exerciseId], examId, versionId, exerciseId, orderIndex, mcGroupId',
  examMcGroups: 'id, examId, versionId, orderIndex',
  students: 'pseudonymId, examId',
  examStudents: '[examId+pseudonymHmac], examId',
  submissions: 'id, examId, pseudonymHmac, [examId+pseudonymVersion]',
  exerciseScores: 'id, submissionId, exerciseId',
  auditLog: 'id, action, timestamp',
  omrTemplates: 'id, examId',
  exerciseResources: 'id, exerciseId, [exerciseId+filename]',
  workspace: 'id',
  offlineQueue: 'id, timestamp, workspaceId',
  trash: 'id, groupId, purgeAfter',
  gradingReviews: 'id, submissionId',
  compiledPdfs: 'slotKey, [lastAccess+sizeBytes]',
  courseDetails: 'id',
  rosterStudents: 'id',
  courseEnrolments: 'id, courseId, studentId',
  gradeItems: 'id, courseId',
  gradeEntries: 'id, itemId, studentId',
  participationNotes: 'id, courseId, studentId',
};

const bytes = (seed: number, length: number) => Uint8Array.from({ length }, (_, i) => (seed * 31 + i * 7) % 256);

/** 23 rows, so the split crosses its batches: every third without blobs, every fourth with a scan only. */
const legacyRows = Array.from({ length: 23 }, (_, i) => {
  const id = `sub-${String(i).padStart(2, '0')}`;
  const row: Record<string, unknown> = {
    id,
    examId: i % 2 ? 'exam-a' : 'exam-b',
    pseudonymHmac: `p${i}`,
    pseudonymVersion: 2,
    createdAt: '2026-11-01T00:00:00Z',
    tiltedPages: null,
    payloadCt: bytes(i + 100, 32),
    payloadIv: bytes(i + 200, 12),
  };
  if (i % 3 !== 0) {
    row.scanCt = bytes(i, 4096);
    row.scanIv = bytes(i + 1, 12);
    if (i % 4 !== 0) {
      row.annotationCt = bytes(i + 2, 512);
      row.annotationIv = bytes(i + 3, 12);
    }
  }
  return row;
});

describe('v21 moves scans and annotations to submissionBlobs (issue #414)', () => {
  it('keeps every byte of a v20 row, split across both tables', async () => {
    const old = new Dexie('BlindGrade');
    old.version(20).stores(V20_STORES);
    await old.open();
    await old.table('submissions').bulkPut(legacyRows);
    old.close();

    const upgraded = new BlindGradeDB();
    await upgraded.open();
    expect(upgraded.verno).toBe(21);

    const rows = await upgraded.submissions.orderBy('id').toArray();
    const blobs = await upgraded.submissionBlobs.orderBy('id').toArray();
    expect(rows).toHaveLength(legacyRows.length);
    for (const [i, legacy] of legacyRows.entries()) {
      const { scanCt, scanIv, annotationCt, annotationIv, ...rest } = legacy;
      // The row keeps everything else as it was, gains the flags and loses the blob fields.
      expect(rows[i]).toEqual({ ...rest, hasScan: scanCt !== undefined, hasAnnotations: annotationCt !== undefined });
      const blob = blobs.find((b) => b.id === legacy.id);
      if (scanCt === undefined) {
        expect(blob).toBeUndefined();
        continue;
      }
      expect(blob).toEqual({ id: legacy.id, scanCt, scanIv, ...(annotationCt ? { annotationCt, annotationIv } : {}) });
    }
    expect(blobs).toHaveLength(legacyRows.filter((r) => r.scanCt).length);
    upgraded.close();
  });
});
