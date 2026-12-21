// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';

import TabsHarness from './TabsHarness.svelte';

afterEach(cleanup);

describe('Tabs with a TabPanel', () => {
  it('links the selected tab and the panel both ways', async () => {
    render(TabsHarness);
    const panel = screen.getByRole('tabpanel');
    const one = screen.getByRole('tab', { name: 'One' });
    expect(one.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(one.id);
    expect(screen.getByRole('tab', { name: 'Two' }).getAttribute('aria-controls')).toBeNull();

    await fireEvent.click(screen.getByRole('tab', { name: 'Two' }));
    await tick();
    expect(panel.getAttribute('aria-labelledby')).toBe(screen.getByRole('tab', { name: 'Two' }).id);
  });
});
