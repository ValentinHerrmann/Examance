import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { clearAllTables, db } from '../src/lib/db/db';
import type { SubmissionRecord } from '../src/lib/db/schema';
import { uint8ArrayToBase64 } from '../src/lib/crypto/aesGcm';
import { submissionRepository } from '../src/lib/repositories/submissionRepository';
import { deleteOldCopy, moveResults } from '../src/lib/services/resultsMover';
import { offlineQueue } from '../src/lib/services/offlineQueue';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { hkdfMasterKey } from './helpers/keys';

// The move reads and writes every blob (issue #414): a move that dropped them would lose the only copy once the old one is deleted.
const mockStorage: Record<string, string> = {};
globalThis.localStorage = {
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => { mockStorage[k] = v; },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => { for (const k of Object.keys(mockStorage)) delete mockStorage[k]; },
  length: 0,
  key: () => null,
};

const EXAM = 'exam-move';
const bytes = (fill: number, length = 64) => new Uint8Array(length).fill(fill);
const sub: SubmissionRecord = {
  id: 'sub-move',
  examId: EXAM,
  pseudonymHmac: 'b'.repeat(64),
  pseudonymVersion: 2,
  scanCt: bytes(5, 2048),
  scanIv: bytes(6, 12),
  annotationCt: bytes(7),
  annotationIv: bytes(8, 12),
  createdAt: '2026-12-01T00:00:00Z',
};
const b64 = (u?: Uint8Array) => (u ? uint8ArrayToBase64(u) : null);

describe('the results move carries scans and annotations (issue #414)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    await clearAllTables();
    offlineQueue.set([]);
    fakeServer.reset();
    fakeServer.state.exams.set(EXAM, { id: EXAM, title: 'Move', created_at: '', pseudonym_version: 2 });
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(9), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  it('browser to server, then the local copy goes with its blobs', async () => {
    fakeServer.state.storageMode = 'hybrid';
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    await submissionRepository.save(sub, key);

    const result = await moveResults('hybrid', 'all-server');
    expect(result.movedExams).toEqual([EXAM]);
    const [onServer] = fakeServer.state.submissions.get(EXAM) ?? [];
    expect(onServer).toMatchObject({
      scan_ciphertext_b64: b64(sub.scanCt),
      scan_iv_b64: b64(sub.scanIv),
      annotation_ciphertext_b64: b64(sub.annotationCt),
      annotation_iv_b64: b64(sub.annotationIv),
    });

    await deleteOldCopy('to-server', result.movedExams);
    expect(await db.submissions.count()).toBe(0);
    expect(await db.submissionBlobs.count()).toBe(0);
  });

  it('server to browser keeps the annotation layer the list leaves out by default', async () => {
    fakeServer.state.storageMode = 'all-server';
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    await submissionRepository.save(sub, key);

    await moveResults('all-server', 'hybrid');
    expect(await db.submissionBlobs.get(sub.id)).toEqual({ id: sub.id, scanCt: sub.scanCt, scanIv: sub.scanIv, annotationCt: sub.annotationCt, annotationIv: sub.annotationIv });
    expect(await db.submissions.get(sub.id)).toMatchObject({ hasScan: true, hasAnnotations: true });
  });
});
