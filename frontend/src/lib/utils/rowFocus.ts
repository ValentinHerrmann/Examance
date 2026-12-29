import { tick } from 'svelte';

/** After a row was added or removed: focus the first field of row *index* (the last row when past the end), else the `data-add-row` button, so focus never falls to the page. */
export async function focusRow(root: HTMLElement | undefined, index: number): Promise<void> {
  await tick();
  const rows = root?.querySelectorAll('tbody tr');
  const row = rows?.[Math.min(index, rows.length - 1)];
  (row?.querySelector<HTMLElement>('input, select') ?? root?.querySelector<HTMLElement>('[data-add-row]'))?.focus();
}
