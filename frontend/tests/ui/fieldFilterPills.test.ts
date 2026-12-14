// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';

import FilterPills from '../../src/lib/components/ui/FilterPills.svelte';
import FieldHarness from './FieldHarness.svelte';

afterEach(cleanup);

describe('Field', () => {
  it('links the hint to the control', async () => {
    render(FieldHarness, { hint: 'Use the pseudonym', required: true });
    await tick();
    const input = screen.getByLabelText(/Name/);
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('Use the pseudonym').id);
    expect(input.getAttribute('aria-required')).toBe('true');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('marks the control invalid and describes it by the error', async () => {
    render(FieldHarness, { hint: 'A hint', error: 'Too short' });
    await tick();
    const input = screen.getByLabelText(/Name/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('Too short').id);
  });
});

describe('FilterPills', () => {
  it('exposes the selected pill with aria-pressed', () => {
    render(FilterPills, { selected: 'a', allLabel: 'All', options: [{ value: 'a', label: 'A', count: 1 }], onSelect: () => {} });
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'A (1)' }).getAttribute('aria-pressed')).toBe('true');
  });
});

