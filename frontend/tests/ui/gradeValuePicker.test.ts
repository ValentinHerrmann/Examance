// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import type { GradingScheme } from '../../src/lib/db/schema';
import GradeValuePicker from '../../src/lib/components/gradebook/GradeValuePicker.svelte';

afterEach(cleanup);

const scheme = (tendencies: boolean): GradingScheme => ({ templateId: 'custom', scale: 'grades', tendencies, symbols: [], categories: [], terms: [], yearAverage: false });

describe('GradeValuePicker', () => {
  it('flags a bare digit so the class list waits for + or − before moving on', async () => {
    const onPick = vi.fn();
    const { getByRole } = render(GradeValuePicker, { scale: 'grades', scheme: scheme(true), label: 'Anna', onPick });
    await fireEvent.click(getByRole('button', { name: '2' }));
    expect(onPick).toHaveBeenLastCalledWith({ value: 2 }, true);
  });

  it('does not wait when the scheme has no tendencies', async () => {
    const onPick = vi.fn();
    const { getByRole } = render(GradeValuePicker, { scale: 'grades', scheme: scheme(false), label: 'Anna', onPick });
    await fireEvent.click(getByRole('button', { name: '2' }));
    expect(onPick).toHaveBeenLastCalledWith({ value: 2 }, false);
  });

  it('a tendency is final', async () => {
    const onPick = vi.fn();
    const { getAllByRole } = render(GradeValuePicker, { scale: 'grades', scheme: scheme(true), value: 2, label: 'Anna', onPick });
    const minus = getAllByRole('button').find((b) => b.textContent === '−')!;
    await fireEvent.click(minus);
    expect(onPick).toHaveBeenLastCalledWith({ value: 2, tendency: '-' });
  });

  it('drops the optimistic mark when the write fails (#467)', async () => {
    let fail!: () => void;
    const onPick = vi.fn(() => new Promise<null>((resolve) => (fail = () => resolve(null))));
    const { getByRole } = render(GradeValuePicker, { scale: 'grades', scheme: scheme(false), value: 3, label: 'Anna', onPick });
    await fireEvent.click(getByRole('button', { name: '2' }));
    expect(getByRole('button', { name: '2' }).getAttribute('aria-pressed')).toBe('true');
    fail();
    await vi.waitFor(() => expect(getByRole('button', { name: '3' }).getAttribute('aria-pressed')).toBe('true'));
    expect(getByRole('button', { name: '2' }).getAttribute('aria-pressed')).toBe('false');
  });
});
