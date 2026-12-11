import { describe, expect, it, vi } from 'vitest';

const post = vi.fn(async (..._args: unknown[]) => ({ id: 'e' }));
vi.mock('../src/lib/api/client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));

import { resyncExam } from '../src/lib/api/examSharing';

describe('resyncExam body (issue #251)', () => {
  it('sends hand-merged LaTeX as `{ latex_body }` and the granular choice (regression: overrides went out as bare strings)', async () => {
    await resyncExam('exam-1', {
      sourceFingerprint: 'f'.repeat(64),
      takeExerciseIds: ['src-1'],
      overrides: { 'src-1': 'merged' },
      fields: ['title'],
      structure: true,
      dropExerciseIds: ['own-2'],
      keepExerciseIds: [],
      keepVersionIds: [],
    });
    const [path, body] = post.mock.calls[0];
    expect(path).toBe('/exams/exam-1/resync');
    expect(body).toMatchObject({
      take_exercise_ids: ['src-1'],
      overrides: { 'src-1': { latex_body: 'merged' } },
      fields: ['title'],
      structure: true,
      drop_exercise_ids: ['own-2'],
      force: false,
    });
    expect(body).not.toHaveProperty('header');
  });
});
