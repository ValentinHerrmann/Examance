import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api/client';

const send = vi.hoisted(() => ({ error: null as unknown }));
vi.mock('#lib/api/integrations', () => ({
  artemisErrorText: (err: unknown) => (err instanceof Error ? `${err.message} (detail)` : String(err)),
  sendArtemisMessage: async () => {
    throw send.error;
  },
  sendArtemisFile: vi.fn(),
  sendResultMails: vi.fn(),
}));

const { createDelivery, stopsRun } = await import('#lib/sharing/delivery');

const delivery = () =>
  createDelivery('artemis', {
    owner: { kind: 'exam', examId: 'exam-1' },
    title: 'Exam',
    files: {} as never,
    artemis: { host: 'artemis.example', courseId: 1, jwt: 'jwt', mode: 'link' },
    language: 'en',
  });
const student = { email: null, mebisId: null, artemisId: '42', pseudonymRaw: '' } as never;

/** Regression (issue #484): an expired Artemis token became a per-student warning, so the run sealed and sent every remaining student first. */
describe('Artemis delivery', () => {
  it('passes a rejected token through unchanged, so the run stops', async () => {
    send.error = new ApiError(400, 'ERR_ARTEMIS_AUTH', 'rejected');
    const failure = await delivery().deliverLink(student, 'key', 'Ada', 'https://x/result#a', null, new Date()).catch((err: unknown) => err);
    expect(failure).toBe(send.error);
    expect(stopsRun(failure)).toBe(true);
  });

  it('keeps other Artemis failures per student', async () => {
    send.error = new ApiError(424, 'ERR_ARTEMIS_UPSTREAM', 'upstream');
    const failure = await delivery().deliverLink(student, 'key', 'Ada', 'https://x/result#a', null, new Date()).catch((err: unknown) => err);
    expect(stopsRun(failure)).toBe(false);
    expect((failure as Error).message).toBe('upstream (detail)');
  });
});
