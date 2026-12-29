// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { faDownload } from '@fortawesome/free-solid-svg-icons';

import Menu from '../../src/lib/components/ui/Menu.svelte';

afterEach(cleanup);

describe('Menu', () => {
  it('shows on its trigger that work started from it is running', async () => {
    const { rerender } = render(Menu, { label: 'Download', icon: faDownload, busy: true });
    const trigger = screen.getByRole('button', { name: 'Download' });
    expect(trigger.getAttribute('aria-busy')).toBe('true');
    expect(trigger.querySelector('.animate-spin')).not.toBeNull();
    await rerender({ busy: false });
    expect(trigger.getAttribute('aria-busy')).toBeNull();
    expect(trigger.querySelector('.animate-spin')).toBeNull();
  });
});
