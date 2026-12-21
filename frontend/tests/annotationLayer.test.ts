import { describe, expect, it, vi } from 'vitest';
import type { SubmissionRecord } from '#lib/db/schema';
import type { VectorStroke } from '#lib/grading/gradingStore';

vi.mock('#lib/db/dbEncryption', () => ({ openAnnotation: vi.fn(), sealAnnotation: vi.fn(async () => ({ ct: 'CT', iv: 'IV' })) }));

const { openAnnotation } = await import('#lib/db/dbEncryption');
const { annotationWrite, loadSubmissionStrokes } = await import('#lib/grading/annotationLayer');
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

describe('loadSubmissionStrokes', () => {
  const keys = { sessionKey: key, fallbackSessionKey: null };
  const ct = new Uint8Array([1]);
  const iv = new Uint8Array([2]);

  it('reads a row without its layer through readLayer and leaves the row untouched (#461)', async () => {
    vi.mocked(openAnnotation).mockResolvedValueOnce(new TextEncoder().encode('[{"tool":"pen","points":[{"x":1,"y":1}]}]'));
    const row = sub();
    const readLayer = vi.fn(async () => sub({ annotationCt: ct, annotationIv: iv }));
    expect(await loadSubmissionStrokes(row, readLayer, keys)).toEqual([{ tool: 'pen', points: [{ x: 1, y: 1 }] }]);
    expect(readLayer).toHaveBeenCalledWith(row);
    expect(openAnnotation).toHaveBeenLastCalledWith('s1', ct, iv, key, null);
    expect(row.annotationIv).toBeUndefined();
  });

  it('skips the read for a row known to have no layer', async () => {
    const readLayer = vi.fn();
    expect(await loadSubmissionStrokes(sub({ hasAnnotations: false }), readLayer, keys)).toEqual([]);
    expect(readLayer).not.toHaveBeenCalled();
  });

  it('throws when the stored layer does not open', async () => {
    vi.mocked(openAnnotation).mockRejectedValueOnce(new Error('bad key'));
    await expect(loadSubmissionStrokes(sub({ annotationCt: ct, annotationIv: iv }), vi.fn(), keys)).rejects.toThrow('bad key');
  });
});
