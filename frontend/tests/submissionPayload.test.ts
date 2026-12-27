import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { submissionServerPayload } from '../src/lib/repositories/submissionRepository';
import type { SubmissionRecord } from '../src/lib/db/schema';

const sub = {
  id: 'sub-1',
  examId: 'exam-1',
  pseudonymHmac: 'p',
  pseudonymVersion: 2,
  scanCt: new Uint8Array([1, 2, 3]),
  scanIv: new Uint8Array(12),
  annotationCt: new Uint8Array([4]),
  annotationIv: new Uint8Array(12),
} as unknown as SubmissionRecord;

describe('submissionServerPayload', () => {
  it('names a sheet as looked through only when the teacher said so', async () => {
    expect(await submissionServerPayload(sub)).not.toHaveProperty('annotations_checked');
    expect(await submissionServerPayload(sub, { annotationsChecked: true })).toHaveProperty('annotations_checked', true);
  });

  it('sends the scan by default', async () => {
    const payload = await submissionServerPayload(sub);
    expect(payload.scan_ciphertext_b64).toBeDefined();
    expect(payload.scan_iv_b64).toBeDefined();
  });

  // Regression (issue #233): every grading save uploaded the whole sealed scan again.
  it('leaves the stored scan untouched with omitScan, but still sends the annotations', async () => {
    const payload = await submissionServerPayload(sub, { omitScan: true });
    expect(payload.scan_ciphertext_b64).toBeUndefined();
    expect(payload.scan_iv_b64).toBeUndefined();
    expect(payload.annotation_ciphertext_b64).toBeDefined();
  });

  // Regression: a grading save echoed the tilted-page count its tab had read, undoing a straighten done meanwhile.
  it('never sends the record\'s tilted-page count, only an explicit one', async () => {
    const read = { ...sub, tiltedPages: 2 } as SubmissionRecord;
    expect('tilted_pages' in (await submissionServerPayload(read, { omitScan: true }))).toBe(false);
    expect((await submissionServerPayload(read, { tilt: 0 })).tilted_pages).toBe(0);
    expect((await submissionServerPayload(read, { tilt: null })).tilted_pages).toBeNull();
  });
});
