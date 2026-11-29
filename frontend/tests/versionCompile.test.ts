import { describe, expect, it } from 'vitest';
import { versionReady, versionsToCompile } from '#lib/exam/versionCompile';

describe('versions the Print step still compiles (issues #339, #348)', () => {
  const statuses = new Map([
    ['a', { angabe: 'current', loesung: 'current' }],
    ['b', { angabe: 'current', loesung: 'stale' }],
    ['n', { angabe: 'none', loesung: 'none' }],
  ] as const);

  it('needs the solution only when it is printed', () => {
    expect(versionsToCompile(['a', 'b', 'n'], statuses, false)).toEqual(['n']);
    expect(versionsToCompile(['a', 'b', 'n'], statuses, true)).toEqual(['b', 'n']);
  });

  it('counts an unknown version as not current', () => {
    expect(versionReady(undefined, false)).toBe(false);
    expect(versionsToCompile(['x'], statuses, false)).toEqual(['x']);
  });
});
