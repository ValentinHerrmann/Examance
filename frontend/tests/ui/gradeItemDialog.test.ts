// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { GradeItemRecord } from '../../src/lib/db/schema';

vi.mock('../../src/lib/gradebook/gradebookData', () => ({ saveGradeItem: vi.fn(async () => []), scaleChangeAllowed: () => true }));

const { default: GradeItemDialog } = await import('../../src/lib/components/gradebook/GradeItemDialog.svelte');
const { schemeFromTemplate } = await import('../../src/lib/gradebook/schemes');

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const scheme = schemeFromTemplate('bavaria_sek1', (k: string) => k);
const sheetItem: GradeItemRecord = {
  id: 'i1',
  courseId: 'c1',
  type: 'presentation',
  title: 'Referat',
  date: '2026-10-01',
  scale: 'raw',
  maxPoints: 10,
  rubric: { sheetId: 's', sheetName: 'Sheet', content: { mode: 'grades', sections: [] } as never, gradeId: 'g' },
};

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

describe('GradeItemDialog (#465)', () => {
  it('keeps the date and maximum the plan saved after the form opened', async () => {
    const onSaved = vi.fn();
    const { rerender } = render(GradeItemDialog, { courseId: 'c1', courseTitle: '10a', scheme, item: sheetItem, members: [], key: null, entries: [], onSaved, inline: true });
    await settle();
    // The plan tab moved the presentation and the row weights changed the maximum.
    await rerender({ item: { ...sheetItem, date: '2026-11-05', maxPoints: 20 } });
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: translate('common.save') }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0]).toMatchObject({ date: '2026-11-05', maxPoints: 20, scale: 'raw' });
  });

  it('saves a key changed on a points-mode sheet use', async () => {
    expect(scheme.scale).toBe('grades');
    const onSaved = vi.fn();
    const keyed = { ...sheetItem, gradingKey: { preset: 'linear_50' as const, cutoffs: [] } };
    render(GradeItemDialog, { courseId: 'c1', courseTitle: '10a', scheme, item: keyed, members: [], key: null, entries: [], onSaved, inline: true });
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: translate('exam.gradingKeyEditor.presets.upperSecondary') }));
    await fireEvent.click(screen.getByRole('button', { name: translate('common.save') }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0].gradingKey.preset).toBe('linear_40');
  });

  it('keeps the latest key of a sheet use when the form did not change it', async () => {
    const onSaved = vi.fn();
    const { rerender } = render(GradeItemDialog, { courseId: 'c1', courseTitle: '10a', scheme, item: sheetItem, members: [], key: null, entries: [], onSaved, inline: true });
    await settle();
    const later = { preset: 'even_split' as const, cutoffs: [] };
    await rerender({ item: { ...sheetItem, gradingKey: later } });
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: translate('common.save') }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0].gradingKey).toEqual(later);
  });
});
