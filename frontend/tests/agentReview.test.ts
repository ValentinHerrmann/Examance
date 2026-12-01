import { describe, expect, it } from 'vitest';
import { AgentReviewQueue } from '../src/lib/grading/agentReview';

const item = (submissionId: string, exerciseId = 'e', reviewedAt?: string) => ({ submissionId, exerciseId, reviewedAt });
const order = Array.from({ length: 10 }, (_, i) => `s${i + 1}`);

describe('AI review queue (issue #368)', () => {
  it('wraps around from a student in the middle to the first with open suggestions', () => {
    const queue = new AgentReviewQueue(order.map((s) => item(s)));
    queue.settle('s10', ['e']);
    expect(queue.nextWithOpen(order, 9)).toBe(0);
  });

  it('skips students whose suggestions are settled', () => {
    const queue = new AgentReviewQueue(order.map((s) => item(s)));
    queue.settle('s1', ['e']);
    queue.settle('s2', ['e']);
    expect(queue.nextWithOpen(order, 9)).toBe(2);
  });

  it('is done once everything is settled', () => {
    const queue = new AgentReviewQueue([item('s1'), item('s2')]);
    queue.settle('s1', ['e']);
    queue.settle('s2', ['e']);
    expect(queue.nextWithOpen(['s1', 's2'], 1)).toBeNull();
  });

  it('walks a confirmed suggestion only when it was asked for', () => {
    const queue = new AgentReviewQueue([item('s1', 'e', '2026-01-01'), item('s2', 'e', '2026-01-01')], { submissionId: 's1', exerciseId: 'e' });
    expect([...queue.submissionIds]).toEqual(['s1']);
    expect(queue.keep('s1')({ id: 'e' })).toBe(true);
    expect(queue.nextWithOpen(['s1'], 0)).toBeNull();
  });
});
