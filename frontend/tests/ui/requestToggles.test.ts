// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import Switch from '../../src/lib/components/ui/Switch.svelte';
import Checkbox from '../../src/lib/components/ui/Checkbox.svelte';

afterEach(cleanup);

// #472: a switch or box whose save fails must keep showing the old state; with onRequest it follows `checked` only.
describe('onRequest toggles', () => {
  it('Switch asks and stays as it was until the caller commits', async () => {
    const onRequest = vi.fn();
    const view = render(Switch, { checked: false, label: 'x', onRequest });
    const button = view.container.querySelector('button')!;
    await fireEvent.click(button);
    expect(onRequest).toHaveBeenCalledWith(true);
    await tick();
    expect(button.getAttribute('aria-checked')).toBe('false');
    await view.rerender({ checked: true, label: 'x', onRequest });
    expect(button.getAttribute('aria-checked')).toBe('true');
  });

  it('Checkbox asks and keeps the box unticked when the caller does not commit', async () => {
    const onRequest = vi.fn();
    const onChange = vi.fn();
    const view = render(Checkbox, { checked: false, label: 'x', onRequest, onChange });
    const box = view.container.querySelector('input')!;
    await fireEvent.click(box);
    await tick();
    expect(onRequest).toHaveBeenCalledWith(true);
    expect(onChange).not.toHaveBeenCalled();
    expect(box.checked).toBe(false);
  });
});
