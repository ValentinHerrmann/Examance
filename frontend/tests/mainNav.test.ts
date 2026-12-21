import { describe, expect, it, vi } from 'vitest';
import { isNavActive } from '#lib/components/layout/mainNav';

vi.mock('../src/lib/stores/navigationStore', () => ({ ADMIN_HOME: '/admin' }));

describe('isNavActive', () => {
  it('matches home only on the root', () => {
    expect(isNavActive('/', '/')).toBe(true);
    expect(isNavActive('/', '/exams')).toBe(false);
  });

  it('counts an exam’s own pages to the exam list', () => {
    expect(isNavActive('/exams', '/exam/abc/print')).toBe(true);
    expect(isNavActive('/exams', '/exams')).toBe(true);
  });

  it('matches other sections by prefix', () => {
    expect(isNavActive('/courses', '/courses/1/sheets')).toBe(true);
    expect(isNavActive('/courses', '/exercises')).toBe(false);
  });
});
