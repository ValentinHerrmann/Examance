// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';

const saveSheetPlan = vi.hoisted(() => vi.fn(async () => []));
vi.mock('../../src/lib/gradebook/gradebookData', async (orig) => ({ ...(await orig<object>()), saveSheetPlan }));
const { default: PlanTab } = await import('../../src/lib/components/sheetUse/PlanTab.svelte');

afterEach(cleanup);

it('leaving the plan without an edit writes nothing: another tab may have stored newer groups', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const item = { id: 'i', courseId: 'c', title: 'Referat', type: 'project', teams: [], schedule: [] };
  const tab = render(PlanTab, { items: [item], members: [], title: 'Referat', courseTitle: 'C', keyOf: () => null, onSaved: vi.fn(), courseId: 'c', group: 'g', signup: null, onSignup: vi.fn(), writer: { entries: [] } } as never);
  tab.unmount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(saveSheetPlan).not.toHaveBeenCalled();
});
