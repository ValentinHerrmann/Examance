// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate, type TranslationKey } from '../../src/lib/i18n';
import type { CourseRecord, GradingScheme } from '../../src/lib/db/schema';

const saveScheme = vi.fn();
vi.mock('../../src/lib/gradebook/gradebookData', () => ({
  saveScheme,
  renameSymbols: vi.fn(async () => {}),
  symbolsInUse: vi.fn(async () => new Set<string>()),
  gradesToConvert: () => 0,
}));

const { default: SchemeDialog } = await import('../../src/lib/components/gradebook/SchemeDialog.svelte');
const { schemeFromTemplate } = await import('../../src/lib/gradebook/schemes');

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const scheme = (): GradingScheme => schemeFromTemplate('bavaria_sek1', (k) => translate(`gradebook.scheme.defaults.${k}`));
const onClose = vi.fn();
const open = async (gradingScheme = scheme(), focus?: 'participation') => {
  const course: CourseRecord = { id: 'c1', title: '10a', gradingScheme };
  render(SchemeDialog, { course, key: null, focus, onSaved: vi.fn(), onClose });
  await settle();
};
const title = () => translate('gradebook.scheme.title');
const dialog = (name = title()) => screen.getByRole('dialog', { name });
const press = async (name: string | RegExp, root = document.body) => {
  await fireEvent.click(within(root).getByRole('button', { name }));
  await settle();
};
const escape = async () => {
  await fireEvent.keyDown(window, { key: 'Escape' });
  await settle();
};
const discardDialog = () => screen.queryByRole('alertdialog', { name: translate('gradebook.scheme.discardTitle') });
const categoryName = () => screen.getAllByRole<HTMLInputElement>('textbox', { name: translate('gradebook.scheme.categoryName') })[0];
const termName = () => screen.getAllByRole<HTMLInputElement>('textbox', { name: translate('gradebook.scheme.termName') })[0];
const template = (id: 'simple' | 'written_oral' | 'bavaria_oberstufe') => {
  const title = translate(`gradebook.scheme.templates.${id}.title`);
  return screen.getByRole<HTMLInputElement>('radio', { name: new RegExp(`^${title}`) });
};

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
  saveScheme.mockReset();
  onClose.mockReset();
});
afterEach(cleanup);

describe('SchemeDialog: edits are not lost', () => {
  it('opens on the dialog itself, not on the template choice', async () => {
    await open();
    expect(document.activeElement).toBe(dialog());
  });

  it('closes at once without changes', async () => {
    await open();
    await escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks on Escape, X and cancel after a change (regression)', async () => {
    await open();
    await fireEvent.input(categoryName(), { target: { value: 'Own' } });
    for (const close of [escape, () => press(translate('common.close')), () => press(translate('common.cancel'))]) {
      await close();
      expect(discardDialog()).toBeTruthy();
      await press(translate('common.cancel'), discardDialog()!);
    }
    expect(onClose).not.toHaveBeenCalled();
    await escape();
    await press(translate('gradebook.scheme.discard'), discardDialog()!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cannot be closed while it saves', async () => {
    saveScheme.mockReturnValue(new Promise(() => {}));
    await open();
    await press(translate('common.save'));
    await escape();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: translate('common.close') }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: translate('common.cancel') }).disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks before a template replaces own categories (regression)', async () => {
    const own = scheme();
    own.categories[0].name = 'Own';
    await open({ ...own, templateId: 'custom' });
    await fireEvent.click(template('simple'));
    await settle();
    expect(categoryName().value).toBe('Own');
    expect(template('simple').checked).toBe(false);
    const ask = () => screen.getByRole('alertdialog', { name: translate('gradebook.scheme.replaceTitle.categories') });
    await press(translate('gradebook.scheme.replaceConfirm'), ask());
    expect(categoryName().value).toBe(translate('gradebook.scheme.defaults.all'));
    expect(template('simple').checked).toBe(true);
  });

  it('asks before a template of other length replaces own terms (regression)', async () => {
    const own = scheme();
    own.terms[0].name = 'Own term';
    await open({ ...own, templateId: 'custom' });
    await fireEvent.click(template('simple'));
    await settle();
    // The same number of school years keeps the terms, so nothing is asked.
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(termName().value).toBe('Own term');
    await fireEvent.click(template('bavaria_oberstufe'));
    await settle();
    expect(termName().value).toBe('Own term');
    await press(translate('gradebook.scheme.replaceConfirm'), screen.getByRole('alertdialog', { name: translate('gradebook.scheme.replaceTitle.terms') }));
    expect(termName().value).toBe(translate('gradebook.scheme.defaults.term1'));
  });

  it('applies a template at once over untouched categories', async () => {
    await open();
    await fireEvent.click(template('written_oral'));
    await settle();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(categoryName().value).toBe(translate('gradebook.scheme.defaults.written'));
  });
});

describe('SchemeDialog: a greyed-out Save says why', () => {
  const save = () => screen.getByRole<HTMLButtonElement>('button', { name: translate('common.save') });
  const start = () => screen.getAllByRole<HTMLInputElement>('textbox', { name: translate('gradebook.scheme.termStart') })[1];
  const type = async (input: HTMLInputElement, value: string) => {
    await fireEvent.input(input, { target: { value } });
    await fireEvent.change(input);
    await settle();
  };
  const reason = () => screen.getByRole('status').textContent ?? '';

  it('marks an invalid term date instead of saving the old one (regression)', async () => {
    saveScheme.mockImplementation(async (course: CourseRecord) => course);
    await open();
    await type(start(), '15/02');
    expect(start().value).toBe('15/02');
    expect(start().getAttribute('aria-invalid')).toBe('true');
    expect(save().disabled).toBe(true);
    expect(reason()).toContain(translate('gradebook.scheme.problems.termStart', { name: scheme().terms[1].name }));
    await type(start(), '1.3');
    expect(start().value).toBe('01.03');
    expect(save().disabled).toBe(false);
    await press(translate('common.save'));
    expect(saveScheme.mock.calls[0][1].terms[1].start).toBe('03-01');
  });

  it.each(['symbolValue', 'symbolPoints'] as const)('marks a %s that is no number instead of storing it as empty (regression)', async (key) => {
    saveScheme.mockImplementation(async (course: CourseRecord) => course);
    await open({ ...scheme(), participation: { calc: 'points', thresholds: [] } }, 'participation');
    const field = () => screen.getAllByRole<HTMLInputElement>('textbox', { name: translate(`gradebook.scheme.${key}`) })[1];
    await type(field(), '2x');
    expect(field().value).toBe('2x');
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(save().disabled).toBe(true);
    expect(reason()).toContain(translate(`gradebook.scheme.problems.${key}`, { name: '+' }));
    // Removing the row above keeps the mark on its own row.
    await press(translate('gradebook.scheme.removeSymbol', { name: '++' }));
    const moved = screen.getAllByRole<HTMLInputElement>('textbox', { name: translate(`gradebook.scheme.${key}`) })[0];
    expect(moved.value).toBe('2x');
    await type(moved, '2,5');
    await press(translate('common.save'));
    expect(saveScheme.mock.calls[0][1].symbols[0][key === 'symbolValue' ? 'value' : 'points']).toBe(2.5);
  });

  it('does not mark a date while it is being typed', async () => {
    await open();
    await fireEvent.input(start(), { target: { value: '1' } });
    await settle();
    expect(start().getAttribute('aria-invalid')).toBeNull();
  });

  it('names a blank category and a zero weight', async () => {
    await open();
    await fireEvent.input(categoryName(), { target: { value: ' ' } });
    await fireEvent.input(screen.getAllByRole('textbox', { name: translate('gradebook.scheme.weight') })[0], { target: { value: '0' } });
    await settle();
    expect(save().disabled).toBe(true);
    expect(reason()).toContain(translate('gradebook.scheme.problems.categoryName'));
    expect(reason()).toContain(translate('gradebook.scheme.problems.categoryWeight'));
  });
});

describe('SchemeDialog: rows keep the focus', () => {
  const fields = (key: string) => screen.getAllByRole('textbox', { name: translate(`gradebook.scheme.${key}` as TranslationKey) });
  const remove = (key: string, name: string) => press(translate(`gradebook.scheme.${key}` as TranslationKey, { name }));

  it('focuses a new row and then the neighbour of a removed one', async () => {
    await open();
    await press(translate('gradebook.scheme.addCategory'));
    expect(document.activeElement).toBe(fields('categoryName')[2]);
    await remove('removeCategory', translate('gradebook.scheme.row', { n: 3 }));
    expect(document.activeElement).toBe(fields('categoryName')[1]);
    await remove('removeCategory', scheme().categories[0].name);
    expect(document.activeElement).toBe(fields('categoryName')[0]);
    await press(translate('gradebook.scheme.addTerm'));
    expect(document.activeElement).toBe(fields('termName')[2]);
    await remove('removeTerm', scheme().terms[0].name);
    expect(document.activeElement).toBe(fields('termName')[0]);
  });

  it('falls back to the add button when no row is left', async () => {
    await open({ ...scheme(), symbols: [{ symbol: '+', value: 2 }] });
    await remove('removeSymbol', '+');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: translate('gradebook.scheme.addSymbol') }));
  });

  it('focuses a new step where it was sorted in', async () => {
    await open({ ...scheme(), participation: { calc: 'points', thresholds: [{ minPoints: -5, value: 4 }, { minPoints: 5, value: 2 }] } }, 'participation');
    await press(translate('gradebook.scheme.addThreshold'));
    expect(document.activeElement).toBe(fields('thresholdMin')[1]);
  });
});
