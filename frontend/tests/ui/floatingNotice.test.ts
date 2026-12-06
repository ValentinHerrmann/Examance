// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import FloatingNotice from '../../src/lib/components/ui/FloatingNotice.svelte';

afterEach(() => cleanup());

describe('FloatingNotice', () => {
  // Regression: the action ran after hide() cleared the notice, so "Resume now" never ended the cool-off.
  it('runs the action and hides the notice', async () => {
    const onClick = vi.fn();
    const { component } = render(FloatingNotice);
    component.show({ message: 'Paused', action: { label: 'Resume now', onClick }, timeoutMs: 30_000, progress: true });
    await tick();
    await fireEvent.click(screen.getByRole('button', { name: 'Resume now' }));
    await tick();
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.queryByText('Paused')).toBeNull();
  });

  // Regression: ending the cool-off on a new student hid whichever notice had replaced its banner.
  it('hides by id only while that notice is still shown', async () => {
    const { component } = render(FloatingNotice);
    const banner = component.show({ message: 'Paused' });
    const undo = component.show({ message: 'Erased' });
    component.hide(banner);
    await tick();
    expect(screen.getByText('Erased')).toBeTruthy();
    component.hide(undo);
    await tick();
    expect(screen.queryByText('Erased')).toBeNull();
  });
});
