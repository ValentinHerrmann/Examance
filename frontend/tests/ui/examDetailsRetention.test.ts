// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { ExamRecord } from '../../src/lib/db/schema';
import type { AutosaveStatus } from '../../src/lib/utils/autosave';

const patch = vi.fn(async (_url: string, body: Record<string, unknown>, _opts?: unknown) => ({ id: 'e1', ...body }));
vi.mock('../../src/lib/api/client', () => ({ api: { patch: (u: string, b: Record<string, unknown>, o?: unknown) => patch(u, b, o) } }));
vi.mock('../../src/lib/db/dbEncryption', () => ({ saveExamEncrypted: vi.fn(async () => {}) }));

const { default: ExamDetailsForm } = await import('../../src/lib/components/exam/ExamDetailsForm.svelte');

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const input = (container: HTMLElement, id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
let lastStatus = (): string => '';
const farFuture = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);

async function editAndSave(retentionUntil: string, change: (c: HTMLElement) => Promise<void>) {
  const exam = { id: 'e1', title: 'T', retentionUntil } as ExamRecord;
  let status: AutosaveStatus = { state: 'idle', error: '' };
  lastStatus = () => status.state;
  const { container } = render(ExamDetailsForm, {
    exam,
    exercises: [],
    onSaved: vi.fn(),
    get status() {
      return status;
    },
    set status(next) {
      status = next;
    },
  });
  await settle();
  await change(container);
  await vi.advanceTimersByTimeAsync(1000);
  await settle();
  return patch.mock.calls[0]?.[1];
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('ExamDetailsForm retention date (#470)', () => {
  it('does not send an unchanged, already expired retention date back', async () => {
    const body = await editAndSave('2020-01-01', async (c) => {
      await fireEvent.input(input(c, 'editNr'), { target: { value: '7' } });
    });
    expect(body).toBeDefined();
    expect(body!.nr).toBe('7');
    expect(body).not.toHaveProperty('retention_until');
  });

  it('sends a changed, valid retention date', async () => {
    const body = await editAndSave('2020-01-01', async (c) => {
      await fireEvent.input(input(c, 'editRetention'), { target: { value: farFuture } });
    });
    expect(body!.retention_until).toBe(farFuture);
  });

  it('never reports a refused date as saved, but keeps the other edits', async () => {
    const body = await editAndSave(farFuture, async (c) => {
      await fireEvent.input(input(c, 'editNr'), { target: { value: '7' } });
      await fireEvent.input(input(c, 'editRetention'), { target: { value: '1999-01-01' } });
    });
    expect(body!.nr).toBe('7');
    expect(body).not.toHaveProperty('retention_until');
    expect(lastStatus()).toBe('invalid');
  });
});
