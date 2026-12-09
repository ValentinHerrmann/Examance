import { afterEach, describe, expect, it, vi } from 'vitest';
import { enterFullscreen, leaveFullscreen } from '#lib/utils/fullscreen';

/** A document whose fullscreen requests land only when `land()` is called. */
function stubDocument() {
  const doc = {
    fullscreenElement: null as object | null,
    exitFullscreen: vi.fn(async () => {
      doc.fullscreenElement = null;
    }),
    documentElement: {
      requestFullscreen: vi.fn(() => new Promise<void>((resolve) => (lands.push(() => {
        doc.fullscreenElement = doc.documentElement;
        resolve();
      })))),
    },
  };
  const lands: (() => void)[] = [];
  vi.stubGlobal('document', doc);
  return { doc, land: () => lands.shift()?.() };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('fullscreen of a cover layer (#430)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('leaves fullscreen that lands after the layer was closed', async () => {
    const { doc, land } = stubDocument();
    enterFullscreen();
    leaveFullscreen();
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
    land();
    await flush();
    expect(doc.exitFullscreen).toHaveBeenCalledOnce();
    expect(doc.fullscreenElement).toBeNull();
  });

  it('keeps the fullscreen of a layer opened again before the old request landed', async () => {
    const { doc, land } = stubDocument();
    enterFullscreen();
    leaveFullscreen();
    enterFullscreen();
    land();
    land();
    await flush();
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
  });

  it('leaves at once when already fullscreen', () => {
    const { doc } = stubDocument();
    doc.fullscreenElement = doc.documentElement;
    leaveFullscreen();
    expect(doc.exitFullscreen).toHaveBeenCalledOnce();
  });

  it('does nothing where the browser has no fullscreen API', () => {
    const { doc } = stubDocument();
    Reflect.deleteProperty(doc.documentElement, 'requestFullscreen');
    expect(() => enterFullscreen()).not.toThrow();
    leaveFullscreen();
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
  });
});
