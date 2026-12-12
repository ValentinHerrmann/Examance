// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/svelte';
import SheetMarkdown from '../../src/lib/components/rubrics/SheetMarkdown.svelte';

describe('SheetMarkdown (issue #387)', () => {
  it('renders runs, lines and lists without stray text (regression: "undefined")', () => {
    const { container } = render(SheetMarkdown, { props: { text: '# teast\n\n*bla* **blabla** blalla\\\n- qasdfasdf\n- sdfsdf' } });
    expect(container.textContent).not.toContain('undefined');
    expect(container.querySelector('em')?.textContent).toBe('bla');
    expect(container.querySelector('strong')?.textContent).toContain('blabla');
    expect(container.querySelector('.font-semibold')?.textContent?.trim()).toBe('teast');
  });
});
