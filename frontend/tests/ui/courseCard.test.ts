// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import CourseCard from '../../src/lib/components/courses/CourseCard.svelte';
import type { CourseRecord } from '../../src/lib/db/schema';

afterEach(() => cleanup());

describe('CourseCard', () => {
  // Regression: Svelte trims a leading space inside an element, so the date stuck to the title ("Bogen· 10.12.2026").
  it('keeps a space between an open set\'s title and its date', () => {
    const { container } = render(CourseCard, {
      course: { id: 'c-1', title: '10a' } as unknown as CourseRecord,
      active: 1,
      left: 0,
      open: [{ key: 'k', kind: 'plain', title: 'Bogen', date: '2026-12-10', graded: 0, total: 1, href: '/x' }],
    });
    expect(container.querySelector('a[href="/x"]')?.textContent).toContain('Bogen · ');
  });
});
