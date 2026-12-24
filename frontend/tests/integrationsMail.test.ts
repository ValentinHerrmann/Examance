import { expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());
vi.mock('#lib/api/client', async (original) => ({ ...(await original<object>()), api: { post } }));
const { sendResultMails } = await import('../src/lib/api/integrations');

it('reads the answer of an API that does not name unlinked and unclear mails yet', async () => {
  post.mockResolvedValue({ failed: [1] });
  expect(await sendResultMails({ kind: 'exam', id: 'e' } as never, 'T', 'de', [])).toEqual({ failed: [1], unlinked: [], unclear: [] });
});
