import { describe, expect, it, vi } from 'vitest';
import type { SubmissionRecord } from '#lib/db/schema';
import type { VectorStroke } from '#lib/grading/gradingStore';

vi.mock('#lib/db/dbEncryption', () => ({ openAnnotation: vi.fn(), sealAnnotation: vi.fn(async () => ({ ct: 'CT', iv: 'IV' })) }));
vi.mock('#lib/repositories/submissionRepository', () => ({ submissionRepository: { getById: vi.fn() } }));

const { annotationWrite } = await import('#lib/grading/annotationLayer');
const key = {} as CryptoKey;
const sub = (fields: Partial<SubmissionRecord> = {}) => ({ id: 's1', ...fields }) as SubmissionRecord;
const stroke = {} as VectorStroke;

describe('annotationWrite', () => {
  it('seals own marks', async () => {
    expect(await annotationWrite(sub(), [stroke], true, key)).toEqual({ annotation: { annotationCt: 'CT', annotationIv: 'IV', hasAnnotations: true }, clearAnnotations: false });
  });

  it('clears only a stored layer', async () => {
    expect((await annotationWrite(sub({ hasAnnotations: true }), [], true, key)).clearAnnotations).toBe(true);
    expect(await annotationWrite(sub(), [], true, key)).toEqual({ clearAnnotations: false });
  });

  it('leaves the layer alone with another student’s strokes', async () => {
    expect(await annotationWrite(sub({ hasAnnotations: true }), [stroke], false, key)).toEqual({ clearAnnotations: false });
  });
});
