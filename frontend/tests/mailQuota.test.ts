import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api/client';
import type { ResultDeliveryInfo } from '#lib/api/resultShares';
import type { ShareListing } from '#lib/sharing/sendRun';

const { sendResultMails, announceResultMails } = vi.hoisted(() => ({ sendResultMails: vi.fn(), announceResultMails: vi.fn() }));
vi.mock('#lib/api/integrations', () => ({ artemisErrorText: String, sendArtemisMessage: vi.fn(), sendArtemisFile: vi.fn(), sendResultMails, announceResultMails }));

const { createDelivery, mailFailureOf } = await import('#lib/sharing/delivery');
const { SendForm } = await import('#lib/sharing/sendForm.svelte');

const allSent = { failed: [], unlinked: [], unclear: [] };

async function queued(count: number) {
  const delivery = createDelivery('email', { owner: { kind: 'exam', examId: 'exam-1' }, title: 'Exam', files: {} as never, language: 'en' });
  for (let i = 0; i < count; i++) await delivery.deliverLink({ email: `s${i}@x.de` } as never, `k${i}`, `Name ${i}`, 'https://x/result#a', null, new Date());
  return delivery;
}

describe('an e-mail run', () => {
  beforeEach(() => {
    sendResultMails.mockReset().mockResolvedValue(allSent);
    announceResultMails.mockReset().mockResolvedValue(undefined);
  });

  it('announces every student before the first mail', async () => {
    announceResultMails.mockImplementation(async () => expect(sendResultMails).not.toHaveBeenCalled());
    expect(await (await queued(45)).finish()).toEqual([]);
    expect(announceResultMails).toHaveBeenCalledOnce();
    expect(announceResultMails.mock.calls[0][1]).toHaveLength(45);
    expect(sendResultMails).toHaveBeenCalledTimes(3);
  });

  it('mails nobody when the announcement fails', async () => {
    announceResultMails.mockRejectedValue(new ApiError(0, 'ERR_NETWORK', 'offline'));
    await expect((await queued(3)).finish()).rejects.toThrow('offline');
    expect(sendResultMails).not.toHaveBeenCalled();
  });

  it.each(['ERR_MAIL_QUOTA', undefined])('stops at a limit (%s) and reports everyone from there on', async (code) => {
    sendResultMails.mockResolvedValueOnce(allSent).mockRejectedValueOnce(new ApiError(429, code as string, 'Limit reached.'));
    const warnings = await (await queued(48)).finish();
    expect(sendResultMails).toHaveBeenCalledTimes(2);
    expect(warnings).toHaveLength(28);
    expect(warnings[0]).toContain('Name 20');
    expect(warnings.every((w) => w.endsWith('Limit reached.'))).toBe(true);
  });

  it('goes on after a group without an answer and reports it as unclear', async () => {
    sendResultMails.mockRejectedValueOnce(new ApiError(500, 'ERR_INTERNAL', 'Down.'));
    const warnings = await (await queued(21)).finish();
    expect(warnings).toHaveLength(20);
    expect(warnings.some((w) => w.includes('Down.'))).toBe(false);
    expect(sendResultMails).toHaveBeenCalledTimes(2);
  });

  it('names each outcome that is not "sent"', async () => {
    sendResultMails.mockResolvedValueOnce({ failed: [0, 1], unlinked: [1], unclear: [2] });
    const warnings = await (await queued(3)).finish();
    expect(new Set(warnings.map((w) => w.replace(/Name \d/, ''))).size).toBe(3);
  });

  it.each([
    [new ApiError(429, 'ERR_MAIL_QUOTA', ''), 'quota'],
    [new ApiError(0, 'ERR_NETWORK', ''), 'unclear'],
    [new ApiError(500, 'ERR_INTERNAL', ''), 'unclear'],
    [new ApiError(503, 'ERR_MAIL_UNAVAILABLE', ''), 'error'],
    [new ApiError(404, 'ERR_SHARE_NOT_FOUND', ''), 'error'],
  ] as const)('classifies a reply mail that failed: %s', (err, kind) => {
    expect(mailFailureOf(err)).toBe(kind);
  });
});

describe('the selection of a send page', () => {
  const row = (key: string, status?: ResultDeliveryInfo['status'], detail: string | null = null) => ({ key, hasSubmission: true, delivery: status && { channel: 'email', status, detail } });
  const form = (students: unknown[]) => new SendForm(() => ({}), () => ({ students, orphans: [], deliveries: [] }) as unknown as ShareListing, () => ({ kind: 'exam', examId: 'exam-1' }));
  const mixed = () => form([row('sent', 'sent'), row('waiting', 'waiting', 'QUOTA'), row('failed', 'failed', 'SMTP'), row('unclear', 'unclear'), row('new'), row('ungraded'), row('meant', 'waiting')]);
  const graded = new Set(['sent', 'waiting', 'failed', 'unclear', 'new']);

  it('starts with exactly the students without a confirmed message; unclear ones are left to the teacher', () => {
    const f = mixed();
    f.preselect(graded);
    expect([...f.selected]).toEqual(['waiting', 'failed', 'new', 'meant']);
    expect(f.unclearCount).toBe(1);
    f.selectUnclear();
    expect([...f.selected]).toEqual(['unclear']);
  });

  it('keeps a selection already made, and after a run only its unsent students', () => {
    const f = mixed();
    f.selected = new Set(['sent', 'waiting', 'unclear']);
    f.preselect(graded);
    expect([...f.selected]).toEqual(['sent', 'waiting', 'unclear']);
    f.keepUnsent();
    expect([...f.selected]).toEqual(['waiting']);
  });

  it('gives one hint per reason', () => {
    expect(form([row('a', 'waiting', 'QUOTA'), row('b')]).undeliveredHints).toEqual({ waiting: true, link: false, address: false });
    expect(form([row('a', 'bounced', '5.1.1'), row('b', 'failed', 'LINK')]).undeliveredHints).toEqual({ waiting: false, link: true, address: true });
  });
});
