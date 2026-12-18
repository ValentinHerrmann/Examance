import { describe, it, expect, vi, beforeEach } from 'vitest';
import { examRepository } from '../src/lib/repositories/examRepository';
import { mapApiToExamRecord, mapExamRecordToApi } from '../src/lib/exam/examMapping';
import { api } from '../src/lib/api/client';
import { db } from '../src/lib/db/db';
import { defaultRetentionUntil } from '../src/lib/exam/retention';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import type { ExamRecord } from '../src/lib/db/schema';

vi.mock('../src/lib/db/db', () => ({
  db: {
    exams: {
      toArray: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockResolvedValue(null),
    },
  },
}));

vi.mock('../src/lib/db/dbEncryption', () => ({
  decryptExam: vi.fn(async (raw: unknown) => raw),
}));

vi.mock('../src/lib/api/client', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../src/lib/services/offlineQueue', () => ({
  enqueueRequest: vi.fn(),
  enqueueOrThrow: vi.fn(),
}));

describe('examRepository mapping & saving', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'server' });
  });

  it('maps API response to ExamRecord including grade, klasse and gradingKey', () => {
    const raw = {
      id: 'ex-123',
      teacher_id: 't-1',
      title: 'Math Test',
      testart: 'Schulaufgabe',
      grade: '10',
      klasse: 'a',
      course: 'Q10 Mathe',
      datum: '14.08.2026',
      nr: '1',
      fach: 'Mathematik',
      lehrernachname: 'Müller',
      info_text: 'Calculator allowed',
      grading_key: { preset: 'linear_40', cutoffs: [] },
    };

    const record = mapApiToExamRecord(raw);
    expect(record.id).toBe('ex-123');
    expect(record.grade).toBe('10');
    expect(record.klasse).toBe('a');
    expect(record.course).toBe('Q10 Mathe');
    expect(record.infoText).toBe('Calculator allowed');
    expect(record.gradingKey).toEqual({ preset: 'linear_40', cutoffs: [] });
  });

  it('maps ExamRecord to API payload including grade, klasse and grading_key', () => {
    const record: ExamRecord = {
      id: 'ex-123',
      teacherId: 't-1',
      title: 'Math Test',
      testart: 'Schulaufgabe',
      grade: '10',
      klasse: 'a',
      datum: '14.08.2026',
      nr: '1',
      fach: 'Mathematik',
      lehrernachname: 'Müller',
      infoText: 'Calculator allowed',
      gradingKey: { preset: 'linear_40', cutoffs: [] },
      retentionUntil: '2027-08-14',
      compilationStatus: 'compiled',
      createdAt: '2026-08-14T00:00:00.000Z',
    };

    const payload = mapExamRecordToApi(record);
    expect(payload.id).toBe('ex-123');
    expect(payload.grade).toBe('10');
    expect(payload.klasse).toBe('a');
    expect(payload.course).toBe('');
    expect(payload.info_text).toBe('Calculator allowed');
    expect(payload.grading_key).toEqual({ preset: 'linear_40', cutoffs: [] });
  });

  it('maps every ExamRecord field from a full API response (regression test for dropped fields on reload)', () => {
    const raw = {
      id: 'ex-full',
      teacher_id: 't-1',
      title: 'Full Exam',
      testart: 'Klausur',
      grade: '10',
      klasse: 'b',
      datum: '14.08.2026',
      nr: '2',
      fach: 'Mathematik',
      topic: 'Rekursion',
      lehrernachname: 'Schmidt',
      info_text: 'No calculator',
      grading_key: { preset: 'linear_40', cutoffs: [{ minPercentage: 50, grade: '4' }] },
      latex_preamble: '\\usepackage{amsmath}',
      latex_template: '\\documentclass{article}',
      num_versions: 2,
      retention_until: '2027-08-14',
      compilation_status: 'compiled',
      created_at: '2026-08-01T00:00:00Z',
    };

    const mapped = mapApiToExamRecord(raw);

    expect(mapped.gradingKey).toEqual(raw.grading_key);
    expect(mapped.topic).toBe('Rekursion');
    expect(mapExamRecordToApi(mapped).topic).toBe('Rekursion');
    expect(mapped.latexPreamble).toBe(raw.latex_preamble);
    expect(mapped.latexTemplate).toBe(raw.latex_template);
    expect(mapped.compilationStatus).toBe('compiled');
    expect(mapped.retentionUntil).toBe('2027-08-14');
  });

  // Regression (#476): the mapper invented a retention date (which a save then sent over the server's), lost a camelCase `resultsPurgedAt`, collapsed a cleared info text and re-split a cleared duration.
  it('round-trips a record without inventing or losing fields', () => {
    const partial = mapApiToExamRecord({ id: 'ex-p', title: 'Header only' });
    expect(partial.retentionUntil).toBeUndefined();
    expect(partial.createdAt).toBeUndefined();
    expect(partial.compilationStatus).toBeUndefined();
    expect('retention_until' in JSON.parse(JSON.stringify(mapExamRecordToApi(partial)))).toBe(false);

    const stored = mapApiToExamRecord({ id: 'ex-s', title: 'Stored', resultsPurgedAt: '2026-01-01T00:00:00Z', infoText: '', datum: '20.05.2025 (30 Min)', durationMinutes: 30 });
    expect(stored.resultsPurgedAt).toBe('2026-01-01T00:00:00Z');
    expect(stored.infoText).toBe('');
    expect(mapExamRecordToApi(stored).info_text).toBe('');

    const cleared = mapExamRecordToApi({ ...stored, datum: '20.05.2025 (30 Min)', durationMinutes: null });
    expect(cleared).toMatchObject({ datum: '20.05.2025 (30 Min)', duration_minutes: null });
    // A pre-#265 archive record has no duration field: its bracket is still split.
    const { durationMinutes: _d, ...legacy } = stored;
    expect(mapExamRecordToApi({ ...legacy, datum: '20.05.2025 (30 Min)' })).toMatchObject({ datum: '20.05.2025', duration_minutes: 30 });
  });

  it('maps a malformed version label and writing space without "undefined" or NaN', () => {
    const mapped = mapApiToExamRecord({ id: 'ex-v', title: 'V', versions: [{ id: 'v1' }], extra_notes: { title: 'Platz' } });
    expect(mapped.versions?.[0].label).toBe('');
    expect(Number.isNaN(mapped.extraNotes?.minHeightCm)).toBe(false);
    expect(Number.isNaN(mapped.extraNotes?.maxHeightCm)).toBe(false);
  });

  it('getAll throws on a failed server read in all-server mode (an empty list would feed export and erasure)', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'server' });
    (api.get as any).mockRejectedValue(new Error('offline'));

    await expect(examRepository.getAll(null)).rejects.toThrow('offline');
  });

  it('getAll falls back to the local copy in hybrid mode', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'server' });
    (api.get as any).mockRejectedValue(new Error('offline'));

    expect(await examRepository.getAll(null)).toEqual([]);
  });

  it('getStructure throws on a failed server read in hybrid mode too (archive and export never pack a stale mirror)', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'server' });
    (api.get as any).mockRejectedValue(new Error('rate limited'));

    await expect(examRepository.getStructure('exam-1')).rejects.toThrow('rate limited');
  });

  it('getById maps grading_key from server response (guards against the [id] page reload bug)', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'server' });
    (api.get as any).mockResolvedValue({
      id: 'ex-1',
      teacher_id: 't-1',
      title: 'Test',
      grading_key: { preset: 'even_split', cutoffs: [] },
      retention_until: '2027-01-01',
      compilation_status: 'pending',
      created_at: '2026-01-01T00:00:00Z',
    });

    const exam = await examRepository.getById('ex-1', null);

    expect(exam?.gradingKey).toEqual({ preset: 'even_split', cutoffs: [] });
  });

  it('issues PATCH request for existing exam ID on save', async () => {
    (api.patch as any).mockResolvedValueOnce({ status: 'ok' });

    const exam: ExamRecord = {
      id: 'exam-99',
      teacherId: 't-1',
      title: 'Updated Exam Title',
      testart: 'Kurzarbeit',
      grade: '10',
      klasse: 'b',
      retentionUntil: '2027-08-14',
      compilationStatus: 'pending',
      createdAt: '2026-08-14T00:00:00.000Z',
    };

    await examRepository.save(exam, null);

    expect(api.patch).toHaveBeenCalledWith(
      '/exams/exam-99',
      expect.objectContaining({
        id: 'exam-99',
        title: 'Updated Exam Title',
        grade: '10',
        klasse: 'b',
      }),
      { silentError: true },
    );
    expect(api.post).not.toHaveBeenCalled();
  });

  // Regression (#466): an expired exam's past date made every save of it answer 422.
  it('leaves the stored expired retention date out of the PATCH, and keeps a valid one', async () => {
    (api.patch as any).mockResolvedValue({ status: 'ok' });
    const exam: ExamRecord = { id: 'exam-old', teacherId: 't-1', title: 'Old', retentionUntil: '2020-01-01', compilationStatus: 'pending', createdAt: '2019-01-01T00:00:00.000Z' };

    await examRepository.save(exam, null);
    const sent = (api.patch as any).mock.calls[0][1];
    expect(sent.title).toBe('Old');
    expect(sent.retention_until).toBeUndefined();

    const valid = defaultRetentionUntil(Date.now(), { minDays: 30, maxDays: 30 });
    await examRepository.save({ ...exam, retentionUntil: valid }, null);
    expect((api.patch as any).mock.calls[1][1].retention_until).toBe(valid);
  });

  // Regression: the expired date was left out only when this browser's copy held the same date, so a save without that copy answered 422.
  it('leaves an expired date out whatever this browser holds', async () => {
    (api.patch as any).mockResolvedValue({ status: 'ok' });
    const exam: ExamRecord = { id: 'exam-no-copy', teacherId: 't-1', title: 'Elsewhere', retentionUntil: '2020-01-01', compilationStatus: 'pending', createdAt: '2019-01-01T00:00:00.000Z' };
    (db.exams.get as any).mockResolvedValueOnce(undefined);
    await examRepository.save(exam, null);
    (db.exams.get as any).mockResolvedValueOnce({ ...exam, retentionUntil: '2019-06-01' });
    await examRepository.save(exam, null);

    expect((api.patch as any).mock.calls.map((call: any[]) => call[1].retention_until)).toEqual([undefined, undefined]);
  });

  // Regression (#466): the create fallback after a 404 sent the expired date and was refused.
  it('replaces an expired date with the default when the PATCH falls back to a create', async () => {
    (api.patch as any).mockRejectedValueOnce({ status: 404 });
    (api.post as any).mockResolvedValueOnce({ status: 'ok' });
    const exam: ExamRecord = { id: 'exam-gone', teacherId: 't-1', title: 'Gone', retentionUntil: '2020-01-01', compilationStatus: 'pending', createdAt: '2019-01-01T00:00:00.000Z' };

    await examRepository.save(exam, null);
    const created = (api.post as any).mock.calls[0][1];
    expect(created.retention_until).toBe(defaultRetentionUntil(Date.now()));
  });

  it('issues POST request for new exam (without ID) on save', async () => {
    (api.post as any).mockResolvedValueOnce({ status: 'ok' });

    const exam: ExamRecord = {
      id: '',
      teacherId: 't-1',
      title: 'New Exam Title',
      testart: 'Kurzarbeit',
      grade: '9',
      klasse: 'c',
      retentionUntil: '2027-08-14',
      compilationStatus: 'pending',
      createdAt: '2026-08-14T00:00:00.000Z',
    };

    await examRepository.save(exam, null);

    expect(api.post).toHaveBeenCalledWith(
      '/exams',
      expect.objectContaining({
        title: 'New Exam Title',
        grade: '9',
        klasse: 'c',
      }),
      { silentError: true },
    );
    expect(api.patch).not.toHaveBeenCalled();
  });
});
