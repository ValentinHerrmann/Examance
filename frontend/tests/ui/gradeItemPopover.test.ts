// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import type { GradeItemRecord, GradingScheme } from '../../src/lib/db/schema';
import GradeItemPopoverHost from './stubs/GradeItemPopoverHost.svelte';

afterEach(cleanup);

const scheme: GradingScheme = { templateId: 'custom', scale: 'grades', tendencies: false, symbols: [], categories: [], terms: [], yearAverage: false };

describe('GradeItemPopover', () => {
  // #412: Edit closed the popover first, then read the item from the cleared `info`.
  it.each(['oral', 'other'] as const)('Edit hands a %s item to the dialog although closing clears the popover', async (type) => {
    const item: GradeItemRecord = { id: 'i1', courseId: 'c1', title: 'Abfrage', type };
    const onEditItem = vi.fn();
    const { getByRole } = render(GradeItemPopoverHost, { item, scheme, onEditItem });
    await fireEvent.click(getByRole('button', { name: /edit|bearbeiten/i }));
    expect(onEditItem).toHaveBeenCalledWith(item);
  });
});
