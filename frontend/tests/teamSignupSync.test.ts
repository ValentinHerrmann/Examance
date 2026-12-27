import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignupLinkInfo } from '../src/lib/api/teamSignups';
import type { CourseMember } from '../src/lib/courses/courseRoster';

const { handle, sealed, info, deleteSignupSubmission } = vi.hoisted(() => {
  const handle = 'a'.repeat(64);
  const sealed = { ciphertext: new Uint8Array(), iv: new Uint8Array() };
  const info: SignupLinkInfo = {
    id: 'L',
    wrappedKey: new Uint8Array(),
    header: sealed,
    minSize: 1,
    maxSize: 4,
    codesRequired: false,
    codesLeft: 0,
    createdAt: '2026-12-01T00:00:00Z',
    expiresAt: '2026-12-31T00:00:00Z',
    claims: [],
    submissions: [
      { id: 'ok', sealed, createdAt: '2026-12-01T00:00:00Z' },
      { id: 'broken', sealed, createdAt: '2026-12-01T00:00:00Z' },
    ],
  };
  return { handle, sealed, info, deleteSignupSubmission: vi.fn(async (..._args: unknown[]) => undefined) };
});

vi.mock('#lib/api/teamSignups', () => ({
  getSignupLink: vi.fn(async () => info),
  deleteSignupSubmission,
  changeSignupClaims: vi.fn(async () => undefined),
  putSignupLink: vi.fn(async () => info),
  addSignupCodes: vi.fn(),
  closeSignupLink: vi.fn(),
}));
vi.mock('#lib/crypto/stickerKey', () => ({ sheetScopeKey: vi.fn(async () => 'scope'), signupHandle: vi.fn(async () => handle) }));
vi.mock('#lib/sharing/shareCrypto', () => ({
  unwrapShareKey: vi.fn(async () => ({ link: { shareId: 'L' }, contentKey: new Uint8Array() })),
  lookupHash: vi.fn(async () => 'hash'),
  lookupSecret: vi.fn(async () => 'secret'),
  wrapShareKey: vi.fn(async () => new Uint8Array()),
  newShareLink: vi.fn(),
}));
vi.mock('#lib/sharing/signupCrypto', () => ({
  // Only the "ok" submission opens; the header and "broken" fail like a damaged ciphertext.
  openSignup: vi.fn(async (_id: string, _key: Uint8Array, part: string) => {
    if (part === 'ok') return { members: [handle] };
    throw new Error('decrypt failed');
  }),
  sealSignup: vi.fn(async () => sealed),
  signupCodeHash: vi.fn(),
  signupContentKey: vi.fn(),
  signupUrl: vi.fn(() => 'https://example.test/s'),
}));
vi.mock('#lib/gradebook/gradebookData', () => ({ saveSheetPlan: vi.fn(async (items: unknown[]) => items) }));

const { syncNotice, syncSignup } = await import('../src/lib/gradebook/teamSignupSync');

describe('team sign-up sync (#467)', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { origin: 'https://example.test' });
    deleteSignupSubmission.mockClear();
  });

  it('deletes only the submissions it read and keeps one it could not open', async () => {
    // Regression: every waiting submission was deleted, so a sign-up that failed to open was lost.
    const members = [{ student: { id: 's1', studentName: 'Ada' } }] as unknown as CourseMember[];
    const sync = await syncSignup({ courseId: 'c', courseTitle: 'C', group: 'g', title: 'T', items: [], members, gradedIds: new Set(), key: null });
    expect(sync?.added).toHaveLength(1);
    // The notice says who came in: teams join the plan without an approval.
    expect(syncNotice(sync)).toMatch(/^1 .*\(Ada\)/);
    expect(deleteSignupSubmission).toHaveBeenCalledTimes(1);
    expect(deleteSignupSubmission).toHaveBeenCalledWith('c', 'scope', 'ok');
  });

  it('hands back the added teams and the link, still to be closed, when it may not be changed any more', async () => {
    const { ApiError } = await import('../src/lib/api/client');
    const { putSignupLink } = await import('../src/lib/api/teamSignups');
    vi.mocked(putSignupLink).mockRejectedValueOnce(new ApiError(403, 'ERR_FEATURE_NOT_ALLOWED', 'off'));
    const members = [{ student: { id: 's1', studentName: 'Ada' } }] as unknown as CourseMember[];
    const sync = await syncSignup({ courseId: 'c', courseTitle: 'C', group: 'g', title: 'T', items: [], members, gradedIds: new Set(), key: null });
    expect(sync).toMatchObject({ added: [expect.stringContaining('(Ada)')], state: { url: 'https://example.test/s', free: 1 } });
  });

  it('hands back the added teams with the error when the link could not be updated', async () => {
    const { putSignupLink } = await import('../src/lib/api/teamSignups');
    const { saveSheetPlan } = await import('../src/lib/gradebook/gradebookData');
    vi.mocked(putSignupLink).mockRejectedValueOnce(new Error('offline'));
    const stored = [{ id: 'i1' }] as unknown as Awaited<ReturnType<typeof saveSheetPlan>>;
    vi.mocked(saveSheetPlan).mockResolvedValueOnce(stored);
    const members = [{ student: { id: 's1', studentName: 'Ada' } }] as unknown as CourseMember[];
    const sync = await syncSignup({ courseId: 'c', courseTitle: 'C', group: 'g', title: 'T', items: [], members, gradedIds: new Set(), key: null });
    expect(sync).toMatchObject({ items: stored, added: [expect.stringContaining('(Ada)')], error: new Error('offline') });
    // Not null: that would read as "no link", and opening a new one would replace the live link.
    expect(sync?.state).toBeUndefined();
  });
});
