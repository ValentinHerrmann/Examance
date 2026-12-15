// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { isPlainShortcut } from '#lib/utils/shortcuts';

function keydown(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, ...init });
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

describe('isPlainShortcut (#457)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('accepts a bare key press', () => {
    expect(isPlainShortcut(keydown('c'))).toBe(true);
  });

  it('rejects Ctrl/Cmd/Alt/Shift combinations so Ctrl+C copies instead of confirming', () => {
    expect(isPlainShortcut(keydown('c', { ctrlKey: true }))).toBe(false);
    expect(isPlainShortcut(keydown('c', { metaKey: true }))).toBe(false);
    expect(isPlainShortcut(keydown('1', { altKey: true }))).toBe(false);
    expect(isPlainShortcut(keydown('C', { shiftKey: true }))).toBe(false);
  });

  it('rejects a held key unless repeats are allowed', () => {
    expect(isPlainShortcut(keydown('c', { repeat: true }))).toBe(false);
    expect(isPlainShortcut(keydown('ArrowLeft', { repeat: true }), { allowRepeat: true })).toBe(true);
  });

  it('rejects keys typed into a field', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      const field = document.createElement(tag);
      document.body.appendChild(field);
      expect(isPlainShortcut(keydown('c', {}, field))).toBe(false);
    }
  });

  it('rejects keys while a dialog is open', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    expect(isPlainShortcut(keydown('c'))).toBe(false);
  });
});
