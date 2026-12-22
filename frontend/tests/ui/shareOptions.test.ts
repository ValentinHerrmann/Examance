// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';
import ShareOptions from '../../src/lib/components/sharing/ShareOptions.svelte';

afterEach(cleanup);

function show(statsCount: number, includeStats: boolean) {
  render(ShareOptions, {
    running: false,
    sendsPdf: false,
    sendsMessage: false,
    blockedCount: () => 0,
    factorMuted: () => false,
    chosenCount: 1,
    keptRange: null,
    factor: 'none',
    includeCode: false,
    expiry: '14',
    statsCount,
    includeStats,
  });
}

const warning = (count: number) => screen.queryByText(translate('sharing.share.fewStatsWarning', { count }));
const statsBox = () => screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(translate('sharing.share.includeStats')) });

describe('ShareOptions class statistics', () => {
  it('shows the number of papers when few are fully graded, and keeps the option usable', () => {
    show(4, true);
    expect(warning(4)).toBeTruthy();
    expect(statsBox().disabled).toBe(false);
  });

  it('shows no warning with enough papers or while the option is off', () => {
    show(5, true);
    expect(warning(5)).toBeNull();
    cleanup();
    show(4, false);
    expect(warning(4)).toBeNull();
  });

  it('greys the option out while no paper is fully graded', () => {
    show(0, false);
    expect(statsBox().disabled).toBe(true);
  });
});
