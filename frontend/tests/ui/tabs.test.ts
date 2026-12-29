// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';

import Tabs from '../../src/lib/components/ui/Tabs.svelte';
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

describe('Tabs in a strip narrower than its tabs', () => {
  it('scrolls the selected tab into view, on opening and on a change', async () => {
    const at = (left: number, width: number) => ({ left, right: left + width, width }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tablist') return at(0, 100);
      const strip = this.closest('[role="tablist"]')?.scrollLeft ?? 0;
      return at((this.textContent?.trim() === 'Two' ? 80 : 0) - strip, 80);
    });
    const props = { items: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }], value: 'two', label: 'Pages' };
    const { rerender } = render(Tabs, { props });
    await tick();
    const strip = screen.getByRole('tablist');
    expect(strip.scrollLeft).toBe(60);
    await rerender({ value: 'one' });
    expect(strip.scrollLeft).toBe(0);
    vi.restoreAllMocks();
  });
});
