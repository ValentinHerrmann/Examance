// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import InfoTip from '../../src/lib/components/help/InfoTip.svelte';

afterEach(cleanup);

const shown = () => screen.queryByRole('tooltip') !== null;

/** Sends the event; `pointerType` only on pointer events. */
async function send(target: Element, type: string, pointerType?: string) {
  const event = new MouseEvent(type);
  if (pointerType) Object.defineProperty(event, 'pointerType', { value: pointerType });
  await fireEvent(target, event);
}

describe.each([true, false])('InfoTip (asText: %s)', (asText) => {
  function setup() {
    const { container } = render(InfoTip, { text: 'Explained', label: 'Median', asText });
    return { wrapper: container.querySelector('span')!, button: screen.getByRole('button', { name: 'Median' }) };
  }

  // Regression: entering opened the tip and the click right after it closed it again.
  it('keeps the tip a mouse opened by hovering when it clicks, and closes it on the next click', async () => {
    const { wrapper, button } = setup();
    await send(wrapper, 'pointerenter', 'mouse');
    await send(wrapper, 'mouseenter');
    expect(shown()).toBe(true);
    await fireEvent.click(button);
    expect(shown()).toBe(true);
    await fireEvent.click(button);
    expect(shown()).toBe(false);
  });

  it('opens on the first tap and closes on the second', async () => {
    const { wrapper, button } = setup();
    // The order browsers use for a tap: the finger is gone before the emulated mouse arrives.
    await send(wrapper, 'pointerenter', 'touch');
    await send(wrapper, 'pointerleave', 'touch');
    await send(wrapper, 'mouseenter');
    await fireEvent.click(button);
    expect(shown()).toBe(true);
    await fireEvent.click(button);
    expect(shown()).toBe(false);
  });

  it('closes when the mouse leaves', async () => {
    const { wrapper } = setup();
    await send(wrapper, 'pointerenter', 'mouse');
    await send(wrapper, 'mouseenter');
    await send(wrapper, 'pointerleave', 'mouse');
    await send(wrapper, 'mouseleave');
    expect(shown()).toBe(false);
  });
});
