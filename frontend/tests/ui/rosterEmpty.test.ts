// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('#lib/utils/studentLookup', () => ({ buildSubmissionMap: async () => new Map() }));

const { default: RosterManager } = await import('../../src/lib/components/manual-grading/RosterManager.svelte');
const { translate } = await import('../../src/lib/i18n');

afterEach(cleanup);

it('offers the page actions in an empty exam list, and no second add button', () => {
  const emptyActions = createRawSnippet(() => ({ render: () => '<button>choose</button>' }));
  render(RosterManager, { examId: 'e', students: [], onAdd: () => {}, emptyActions });
  expect(screen.getByRole('heading', { name: translate('lms.students.empty.title') })).toBeTruthy();
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['choose']);
});
