/** Regression (#480): `statistics_get` refused in hybrid mode although the statistics are anonymised records that always live on the server. */
import { describe, expect, it } from 'vitest';
import { requireStatisticsScope } from '../bridge/tools/results';

const ctx = (storageMode: 'hybrid' | 'all-server', requested: string[], scopes: string[]) => ({ storageMode, requested: new Set(requested), scopes: new Set(scopes) });

describe('statistics_get scope', () => {
  it('runs in hybrid mode when the token asked for results:read', () => {
    expect(() => requireStatisticsScope(ctx('hybrid', ['results:read'], []))).not.toThrow();
  });

  it('still needs results:read in effect outside hybrid mode', () => {
    expect(() => requireStatisticsScope(ctx('all-server', ['results:read'], []))).toThrow(/not in effect/);
    expect(() => requireStatisticsScope(ctx('all-server', ['results:read'], ['results:read']))).not.toThrow();
  });

  it('never runs for a token without results:read', () => {
    expect(() => requireStatisticsScope(ctx('hybrid', ['exercises:read'], []))).toThrow();
  });
});
