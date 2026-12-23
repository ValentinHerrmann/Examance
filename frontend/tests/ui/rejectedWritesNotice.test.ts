// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';
import RejectedWritesNotice from '../../src/lib/components/storage/RejectedWritesNotice.svelte';
import { db } from '../../src/lib/db/db';
import { translate } from '../../src/lib/i18n';
import { rejectedWritesStore } from '../../src/lib/services/offlineQueue';

afterEach(cleanup);

it('names the exams this browser knows, what was refused in them, and the reason', async () => {
  await db.exams.put({ id: 'e', teacherId: 't', title: 'Schulaufgabe 1' } as never);
  rejectedWritesStore.set({ count: 4, lastMessage: 'gone', urls: ['/exams/e/students', '/exams/e/submissions', '/exams/e/submissions/s/scores', '/exams/unknown/students', '/roster/students/x'] });
  const { container } = render(RejectedWritesNotice);
  const kind = (name: string) => translate(`misc.rejectedWrites.kinds.${name}` as never);
  const affected = [translate('misc.rejectedWrites.exam', { title: 'Schulaufgabe 1', names: ['students', 'papers', 'points'].map(kind).join(', ') }), kind('students'), kind('courses')].join('; ');
  await vi.waitFor(() => expect(container.textContent).toContain(translate('misc.rejectedWrites.affected', { affected })));
  expect(container.textContent).toContain(translate('misc.rejectedWrites.reason', { message: 'gone' }));
});
