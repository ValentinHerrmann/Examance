import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debounce } from '#lib/utils/debounce';

describe('debounce', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs once after the last call, with its arguments', () => {
    const fn = vi.fn();
    const call = debounce(fn, 100);
    call(1);
    vi.advanceTimersByTime(50);
    call(2);
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledOnce();
    expect(fn).toHaveBeenCalledWith(2);
  });

  it('drops a waiting run on cancel', () => {
    const fn = vi.fn();
    const call = debounce(fn, 100);
    call();
    call.cancel();
    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();
  });
});
