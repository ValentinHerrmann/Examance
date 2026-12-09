import { describe, expect, it, vi } from 'vitest';
import type { GradeItemRecord } from '#lib/db/schema';

const mocks = vi.hoisted(() => ({ calls: [] as unknown[], fail: false }));
vi.mock('#lib/api/resultShares', () => ({
  // A plain function, not vi.fn: the spy's own bookkeeping would report the rejection as unhandled.
  revokeAllResultShares: async (owner: unknown) => {
    mocks.calls.push(owner);
    if (mocks.fail) throw new Error('offline');
  },
  listResultShares: vi.fn(),
  listResultDeliveries: vi.fn(),
}));
vi.mock('#lib/crypto/stickerKey', () => ({ sheetScopeKey: async (group: string) => `scope-${group}`, rosterShareKey: vi.fn() }));

import { revokeSheetUse } from '#lib/sharing/sheetShare';

const item = { id: 'item-1', courseId: 'course-1', rubricGroup: 'group-1' } as GradeItemRecord;

describe('revokeSheetUse (issue #427)', () => {
  it('revokes every link of the use under its scope key', async () => {
    mocks.fail = false;
    mocks.calls = [];
    await revokeSheetUse(item);
    expect(mocks.calls).toEqual([{ kind: 'sheet', courseId: 'course-1', scopeKey: 'scope-group-1' }]);
  });

  it('rejects when the revoke fails, so the delete stops before anything is removed', async () => {
    mocks.fail = true;
    await expect(revokeSheetUse(item)).rejects.toThrow('offline');
  });
});
