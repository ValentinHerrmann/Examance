// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import PageEditLayer from '../../src/lib/components/latex/PageEditLayer.svelte';

afterEach(() => cleanup());

function pointer(host: HTMLElement, type: string, x: number, buttons: number) {
  host.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, button: 0, buttons, clientX: x, clientY: 10 }));
}

describe('PageEditLayer drags (issue #356)', () => {
  // Regression: a slow anchor lookup of the first press landed after the second press and became the second drag's anchor.
  it('never starts a drag at an earlier press’s anchor', async () => {
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(0), 0));
    const host = document.createElement('div');
    document.body.append(host);
    const lookups: { x: number; resolve: () => void }[] = [];
    const locator = { pointAt: (x: number) => ({ page: 1, x, y: 10 }), clientOf: () => null };
    const locate = () => new Promise<typeof locator>((resolve) => lookups.push({ x: -1, resolve: () => resolve(locator) }));
    const onDrag = vi.fn();
    render(PageEditLayer, { host, locate, scroller: () => null, version: 0, edit: { onDrag, onText: () => {} } });
    await tick();
    pointer(host, 'pointerdown', 10, 1);
    pointer(host, 'pointerup', 10, 0);
    pointer(host, 'pointerdown', 100, 1);
    const [first, second] = lookups;
    second.resolve();
    await new Promise((r) => setTimeout(r, 0));
    first.resolve();
    await new Promise((r) => setTimeout(r, 0));
    pointer(host, 'pointermove', 150, 1);
    await new Promise((r) => setTimeout(r, 0));
    lookups.slice(2).forEach((l) => l.resolve());
    await new Promise((r) => setTimeout(r, 0));
    expect(onDrag).toHaveBeenCalled();
    expect(onDrag.mock.calls.at(-1)![0].clientX).toBe(100);
    vi.unstubAllGlobals();
  });
});

describe('PageEditLayer cursor (issue #469)', () => {
  it('clears the text cursor on the host when it is destroyed', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const locate = async () => null;
    const { unmount } = render(PageEditLayer, { host, locate, scroller: () => null, version: 0, edit: { onDrag: () => {}, onText: () => {} } });
    await tick();
    expect(host.style.cursor).toBe('text');
    unmount();
    expect(host.style.cursor).toBe('');
  });
});
