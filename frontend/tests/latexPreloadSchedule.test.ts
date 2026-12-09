// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRELOAD_DELAY_MS, whenIdleAfterLoad } from '../src/lib/latex/preload';

// Issue #414: the engine download waits for the load event, a quiet delay and an idle moment.
describe('whenIdleAfterLoad', () => {
  let readyState: DocumentReadyState;

  beforeEach(() => {
    vi.useFakeTimers();
    readyState = 'loading';
    vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('waits for the load event and the delay before running', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const run = vi.fn();
    whenIdleAfterLoad(run);

    vi.advanceTimersByTime(PRELOAD_DELAY_MS * 2);
    expect(run).not.toHaveBeenCalled();

    readyState = 'complete';
    window.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(PRELOAD_DELAY_MS - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    // Without requestIdleCallback (Safari) the delay alone gates it.
    vi.runOnlyPendingTimers();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('starts the delay at once on a page that has already loaded and runs in an idle callback', () => {
    readyState = 'complete';
    const idle = vi.fn((cb: () => void) => {
      cb();
      return 1;
    });
    vi.stubGlobal('requestIdleCallback', idle);
    const run = vi.fn();
    whenIdleAfterLoad(run);

    vi.advanceTimersByTime(PRELOAD_DELAY_MS);
    expect(idle).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('never runs once cancelled', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const run = vi.fn();
    const cancel = whenIdleAfterLoad(run);

    readyState = 'complete';
    window.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(PRELOAD_DELAY_MS / 2);
    cancel();
    vi.advanceTimersByTime(PRELOAD_DELAY_MS * 2);
    expect(run).not.toHaveBeenCalled();
  });
});
