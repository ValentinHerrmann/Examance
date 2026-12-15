import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api/client';
import { importRoster } from '../src/lib/archive/rosterImport';
import { newReport } from '../src/lib/archive/report';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '../src/lib/repositories/rosterRepository';

vi.mock('../src/lib/repositories/rosterRepository', () => ({
  courseRepository: { getAll: vi.fn(), save: vi.fn() },
  rosterStudentRepository: { getAll: vi.fn(), save: vi.fn() },
  enrolmentRepository: { getAll: vi.fn(), save: vi.fn() },
}));
vi.mock('../src/lib/repositories/gradebookRepository', () => ({
  gradeItemRepository: { getAll: vi.fn().mockResolvedValue([]), save: vi.fn() },
  gradeEntryRepository: { getAll: vi.fn().mockResolvedValue([]), save: vi.fn() },
}));
vi.mock('../src/lib/repositories/participationRepository', () => ({
  participationNoteRepository: { getAll: vi.fn().mockResolvedValue([]), save: vi.fn() },
}));

const key = {} as CryptoKey;
const conflict = () => new ApiError(409, 'ERR_CONFLICT', 'taken');

describe('importRoster', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(courseRepository.getAll).mockResolvedValue([]);
    vi.mocked(rosterStudentRepository.getAll).mockResolvedValue([]);
    vi.mocked(enrolmentRepository.getAll).mockResolvedValue([]);
  });

  it('reports a failed retry under a fresh id instead of aborting the import', async () => {
    // The id is taken (409), and the retry under a fresh id fails too.
    vi.mocked(courseRepository.save).mockRejectedValueOnce(conflict()).mockRejectedValueOnce(new Error('server down'));
    vi.mocked(rosterStudentRepository.save).mockRejectedValueOnce(conflict()).mockRejectedValueOnce(new Error('server down'));
    const payload = {
      courses: [{ id: 'c-1', title: 'Q11' }],
      rosterStudents: [{ id: 's-1' }],
      exams: [{ id: 'exam-1', courseId: 'c-1' }],
    };
    const report = newReport('import');
    const errors: string[] = [];

    await expect(importRoster(payload, key, report, errors)).resolves.toEqual([]);

    expect(report.counts.courses?.failed).toBe(1);
    expect(report.counts.rosterStudents?.failed).toBe(1);
    expect(errors).toHaveLength(2);
    // The exam's link to the course that never arrived is dropped.
    expect(payload.exams[0].courseId).toBeNull();
  });

  it('counts failed course memberships in the report', async () => {
    vi.mocked(enrolmentRepository.save).mockRejectedValueOnce(new Error('refused'));
    const payload = {
      courses: [{ id: 'c-1', title: 'Q11' }],
      rosterStudents: [{ id: 's-1' }],
      courseEnrolments: [{ id: 'e-1', courseId: 'c-1', studentId: 's-1' }],
    };
    const report = newReport('import');
    const errors: string[] = [];

    await importRoster(payload, key, report, errors);

    expect(report.counts.enrolments?.failed).toBe(1);
    expect(errors).toEqual(['Course membership: refused']);
  });
});
