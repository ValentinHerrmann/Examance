import { describe, expect, it } from 'vitest';
import { translateIn, loadLocale } from '../src/lib/i18n/index';

describe('plural placeholders', () => {
  it('picks the first form for exactly 1 and the second otherwise', async () => {
    await loadLocale('de');
    await loadLocale('en');
    expect(translateIn('de', 'home.tasks.objections', { count: 1 })).toMatch(/^1 Einspruch /);
    expect(translateIn('de', 'home.tasks.objections', { count: 0 })).toMatch(/^0 Einsprüche /);
    expect(translateIn('de', 'home.tasks.objections', { count: '1.000' })).toMatch(/^1\.000 Einsprüche /);
    expect(translateIn('en', 'home.tasks.retention', { count: 1 })).toBe('1 exam is past its retention date');
    expect(translateIn('en', 'home.tasks.retention', { count: 2 })).toBe('2 exams are past their retention date');
  });

  it('decides per variable', () => {
    expect(translateIn('de', 'exam.exerciseList.summary', { count: 1, points: 12 })).toBe('1 Aufgabe · 12 Punkte');
  });
});
