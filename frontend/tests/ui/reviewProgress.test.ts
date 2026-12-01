// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import ReviewProgress from '../../src/lib/components/verify/ReviewProgress.svelte';
import { translate } from '../../src/lib/i18n';

afterEach(cleanup);

describe('ReviewProgress', () => {
  // Regression: the bar labels rendered their i18n keys ("scanning.overview.progressFailedLabel") instead of the text; labels now arrive translated.
  it('shows the given labels and what is left per queue', async () => {
    const { container, getByText } = render(ReviewProgress, {
      heading: 'Progress',
      overall: '2 of 12',
      rows: [
        { key: 'failed', tone: 'failed', label: 'Failed', reviewed: 0, total: 0 },
        { key: 'sure', tone: 'sure', label: 'Sure', reviewed: 2, total: 12 },
      ],
    });
    await tick();
    expect(container.textContent).not.toContain('scanning.overview.');
    expect(getByText('Failed')).toBeTruthy();
    expect(getByText('Sure')).toBeTruthy();
    expect(getByText(translate('scanning.overview.progressRemaining', { count: 10 }))).toBeTruthy();
  });
});
