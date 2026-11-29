import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPeekTimer } from '../src/lib/utils/peekTimer';

afterEach(() => vi.useRealTimers());

describe('createPeekTimer', () => {
  it('folds only after the grace period following a commit', () => {
    vi.useFakeTimers();
    const onFold = vi.fn();
    const peek = createPeekTimer(onFold, 1000);
    peek.commit();
    vi.advanceTimersByTime(999);
    expect(onFold).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFold).toHaveBeenCalledTimes(1);
  });

  it('never folds while the user keeps interacting (typing, focusing another filter)', () => {
    vi.useFakeTimers();
    const onFold = vi.fn();
    const peek = createPeekTimer(onFold, 1000);
    peek.commit();
    vi.advanceTimersByTime(500);
    peek.hold();
    vi.advanceTimersByTime(5000);
    expect(onFold).not.toHaveBeenCalled();
  });

  it('does not fold without a commit', () => {
    vi.useFakeTimers();
    const onFold = vi.fn();
    const peek = createPeekTimer(onFold, 1000);
    peek.hold();
    vi.advanceTimersByTime(5000);
    expect(onFold).not.toHaveBeenCalled();
  });
});
