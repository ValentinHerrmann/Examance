// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import HomeRecentExams from '../../src/lib/components/home/HomeRecentExams.svelte';
import type { ExamRecord } from '../../src/lib/db/schema';

afterEach(cleanup);

const exam = { id: 'e-1', testart: 'Kurzarbeit', nr: '1', fach: 'Informatik', grade: '9', klasse: 'a', datum: '03.12.2026' };

function cardText(title: string) {
  const { container } = render(HomeRecentExams, { exams: [{ ...exam, title } as unknown as ExamRecord], total: 1, stats: null, studentCounts: null });
  return [...container.querySelectorAll('a[href="/exam/e-1"] span')].map((el) => el.textContent);
}

describe('HomeRecentExams', () => {
  // Regression: the line checked the bare year "9" against a title that says "9a", so a lone "9" stayed.
  it('repeats nothing a generated title already says', () => {
    const title = 'Kurzarbeit 1 · Informatik 9a · 03.12.2026';
    expect(cardText(title)).toEqual([title]);
  });

  it('names subject, course and type under a custom title', () => {
    expect(cardText('Netzwerke')).toEqual(['Netzwerke', 'Informatik · 9a · Kurzarbeit']);
  });
});
