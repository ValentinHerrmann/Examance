// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { isPublicPath, isUnlockPath, isGradeActivePath, studentLinkRepair, mayGuardLeave, resumeNavigation } from '../src/lib/stores/navigationStore';

describe('navigationStore public path helpers', () => {
  it('identifies public paths correctly without an unlocked session', () => {
    expect(isPublicPath('/unlock')).toBe(true);
    expect(isPublicPath('/legal/impressum')).toBe(true);
    expect(isPublicPath('/legal/datenschutz')).toBe(true);
    expect(isPublicPath('/reset-password')).toBe(true);
    expect(isPublicPath('/reset-password?token=abcdef')).toBe(true);
    expect(isPublicPath('/forgot-password')).toBe(true);
    expect(isPublicPath('/register')).toBe(true);
    expect(isPublicPath('/verify-email?token=abcdef')).toBe(true);
    expect(isPublicPath('/result')).toBe(true);
    expect(isPublicPath('/teams')).toBe(true);
  });

  it('rejects protected paths', () => {
    expect(isPublicPath('/')).toBe(false);
    expect(isPublicPath('/admin/users')).toBe(false);
    expect(isPublicPath('/exam/new')).toBe(false);
    expect(isPublicPath('/exercises')).toBe(false);
    expect(isPublicPath('/results')).toBe(false);
    expect(isPublicPath('/teams/x')).toBe(false);
  });

  it('identifies unlock path correctly', () => {
    expect(isUnlockPath('/unlock')).toBe(true);
    expect(isUnlockPath('/unlock/something')).toBe(false);
    expect(isUnlockPath('/')).toBe(false);
  });

  it('identifies grade active path correctly', () => {
    expect(isGradeActivePath('/exam/123/grade', '?submissionId=s')).toBe(true);
    expect(isGradeActivePath('/exam/123/grade', '?view=full')).toBe(true);
    expect(isGradeActivePath('/exam/123/grade', '?exercise=e')).toBe(true);
    expect(isGradeActivePath('/exam/123/grade')).toBe(false);
    expect(isGradeActivePath('/exam/123')).toBe(false);
    expect(isGradeActivePath('/exam/123/grade/mc', '?submissionId=s&exerciseId=e')).toBe(false);
  });
});

describe('studentLinkRepair', () => {
  const fragment = '3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b.AAAAAAAAAAAAAAAAAAAAAA';
  const repair = (href: string) => studentLinkRepair(new URL(href));

  // Regression: these landed signed-out students on the sign-in page.
  it('repairs an encoded "#" and a changed path back to the student page', () => {
    expect(repair(`https://app.example/result%23${fragment}`)).toBe(`https://app.example/result#${fragment}`);
    expect(repair(`https://app.example/teams%23${fragment}`)).toBe(`https://app.example/teams#${fragment}`);
    expect(repair(`https://app.example/Result#${fragment}`)).toBe(`https://app.example/result#${fragment}`);
    expect(repair(`https://app.example/TEAMS/#${fragment}`)).toBe(`https://app.example/teams#${fragment}`);
  });

  it('leaves intact links and other pages alone', () => {
    expect(repair(`https://app.example/result#${fragment}`)).toBeNull();
    expect(repair(`https://app.example/result#${fragment})`)).toBeNull();
    expect(repair('https://app.example/Result')).toBeNull();
    expect(repair(`https://app.example/reset-password#${fragment}`)).toBeNull();
    expect(repair('https://app.example/exams')).toBeNull();
  });
});

describe('leave guard', () => {
  it('never blocks the idle lock, sign-out or a move to /unlock', () => {
    expect(mayGuardLeave(false, null)).toBe(false);
    expect(mayGuardLeave(false, new URL('https://app.example/exams'))).toBe(false);
    expect(mayGuardLeave(true, new URL('https://app.example/unlock'))).toBe(false);
  });

  it('guards an ordinary move of an unlocked session', () => {
    expect(mayGuardLeave(true, new URL('https://app.example/exams'))).toBe(true);
    expect(mayGuardLeave(true, null)).toBe(true);
  });

  it('resumes back/forward through history and another origin as a full load', () => {
    const go = vi.spyOn(history, 'go').mockImplementation(() => {});
    resumeNavigation(new URL(location.href), -1);
    expect(go).toHaveBeenCalledWith(-1);
    go.mockRestore();
    const assign = vi.fn();
    vi.stubGlobal('location', { origin: 'https://app.example', set href(v: string) { assign(v); } });
    resumeNavigation(new URL('https://other.example/page'));
    expect(assign).toHaveBeenCalledWith('https://other.example/page');
    vi.unstubAllGlobals();
  });
});
