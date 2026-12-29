// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';

import ScoreRow from '../../src/lib/components/grading/ScoreRow.svelte';

afterEach(cleanup);

describe('ScoreRow', () => {
  it.each([[8, 'w-8!'], [10.5, 'w-10!'], [12.25, 'w-13!']])('gives the locked MC score %s a field wide enough for its digits', (value, width) => {
    const noop = () => {};
    render(ScoreRow, {
      label: createRawSnippet(() => ({ render: () => '<span>1</span>' })),
      value, max: 20, active: false, manual: false, readonlyReason: 'MC', resettable: false, ariaLabel: 'score',
      onSelect: noop, onValue: noop, onReset: noop,
    });
    expect(screen.getByLabelText('score').classList.contains(width)).toBe(true);
  });
});
