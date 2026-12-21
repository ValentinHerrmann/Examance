/** The connector's local engine runs one compile at a time, like the browser worker. */
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).__ENGINE_SUMS__ = '';
  return { running: 0, most: 0 };
});

vi.mock('#lib/latex/engine/host', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createEngineHost: () => ({
    setAssets: async () => {},
    boot: async () => {},
    dropSession: () => {},
    compile: async () => {
      state.running++;
      state.most = Math.max(state.most, state.running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      state.running--;
      return { success: true };
    },
  }),
}));

const { LocalEngine } = await import('../bridge/engine');

describe('LocalEngine.compile', () => {
  // Regression (#470): parallel compiles could drop a format a running compile still reads.
  it('never runs two compiles at once', async () => {
    const api = { get: async () => ({ files: [] }) };
    const engine = new LocalEngine(api as never, { cacheDir: '/nonexistent' } as never);
    const answers = await Promise.all(['a', 'b', 'c'].map((session) => engine.compile('x', [], session)));
    expect(answers.every((a) => a.success)).toBe(true);
    expect(state.most).toBe(1);
  });
});
