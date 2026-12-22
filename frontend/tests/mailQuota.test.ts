import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api/client';
import type { ResultDeliveryInfo } from '#lib/api/resultShares';
import type { ShareListing } from '#lib/sharing/sendRun';

const sendResultMails = vi.hoisted(() => vi.fn());
vi.mock('#lib/api/integrations', () => ({ artemisErrorText: String, sendArtemisMessage: vi.fn(), sendArtemisFile: vi.fn(), sendResultMails }));

const { createDelivery } = await import('#lib/sharing/delivery');
const { SendForm } = await import('#lib/sharing/sendForm.svelte');

const keys = (batch: { studentKey: string }[]) => batch.map((r) => r.studentKey);

async function queued(count: number) {
  const delivery = createDelivery('email', { owner: { kind: 'exam', examId: 'exam-1' }, title: 'Exam', files: {} as never, language: 'en' });
  for (let i = 0; i < count; i++) await delivery.deliverLink({ email: `s${i}@x.de` } as never, `k${i}`, `Name ${i}`, 'https://x/result#a', null, new Date());
  return delivery;
}

describe('an e-mail run and the daily quota', () => {
  beforeEach(() => sendResultMails.mockReset().mockResolvedValue({ failed: [], unlinked: [] }));

  it('stops at the first refused group and reports everyone from there on', async () => {
    sendResultMails.mockResolvedValueOnce({ failed: [], unlinked: [] }).mockRejectedValueOnce(new ApiError(429, 'ERR_MAIL_QUOTA', 'Quota used up.'));
    const warnings = await (await queued(48)).finish();
    expect(sendResultMails).toHaveBeenCalledTimes(2);
    expect(warnings).toHaveLength(28);
    expect(warnings[0]).toContain('Name 20');
    expect(warnings.every((w) => w.endsWith('Quota used up.'))).toBe(true);
  });

  it('names the students still waiting with each group', async () => {
    await (await queued(45)).finish();
    const waiting = sendResultMails.mock.calls.map((call) => call[4].waiting);
    expect(waiting.map((w) => w.length)).toEqual([25, 5, 0]);
    expect(waiting[1]).toEqual(keys(sendResultMails.mock.calls[2][3]));
  });

  it('goes on after any other refusal', async () => {
    sendResultMails.mockRejectedValueOnce(new ApiError(503, 'ERR_MAIL_UNAVAILABLE', 'Down.'));
    expect(await (await queued(21)).finish()).toHaveLength(20);
    expect(sendResultMails).toHaveBeenCalledTimes(2);
  });

  it('names the reason of a student without a live link', async () => {
    sendResultMails.mockResolvedValueOnce({ failed: [0, 1], unlinked: [1] });
    const [refused, unlinked] = await (await queued(2)).finish();
    expect(unlinked.replace('Name 1', '').length).toBeGreaterThan(refused.replace('Name 0', '').length);
  });
});

describe('the selection of a send page', () => {
  const row = (key: string, delivery?: Partial<ResultDeliveryInfo>) => ({ key, hasSubmission: true, delivery: delivery && { channel: 'email', detail: null, ...delivery } });
  const form = (students: unknown[]) => new SendForm(() => ({}), () => ({ students, orphans: [], deliveries: [] }) as unknown as ShareListing, () => ({ kind: 'exam', examId: 'exam-1' }));
  const stopped = { status: 'failed', detail: 'QUOTA' } as const;

  it('starts with exactly the students the quota stopped, else with the graded ones', () => {
    const graded = new Set(['a', 'b', 'c']);
    const resumed = form([row('a', { status: 'sent' }), row('b', stopped), row('c', stopped)]);
    resumed.preselect(graded);
    expect([...resumed.selected]).toEqual(['b', 'c']);
    const fresh = form([row('a'), row('b', { status: 'sent' })]);
    fresh.preselect(graded);
    expect(fresh.selected).toBe(graded);
  });

  it('keeps a selection already made on a reload, and moves on to the stopped students after a run', () => {
    const f = form([row('a', { status: 'sent' }), row('b', stopped)]);
    f.selected = new Set(['a', 'b']);
    f.preselect(new Set(['a', 'b']));
    expect([...f.selected]).toEqual(['a', 'b']);
    expect(f.selectStopped()).toBe(true);
    expect([...f.selected]).toEqual(['b']);
  });

  it('gives one hint per reason', () => {
    expect(form([row('a', stopped)]).undeliveredHints).toEqual({ quota: true, link: false, address: false });
    expect(form([row('a', { status: 'bounced', detail: '5.1.1' }), row('b', { status: 'failed', detail: 'LINK' })]).undeliveredHints).toEqual({ quota: false, link: true, address: true });
  });
});
