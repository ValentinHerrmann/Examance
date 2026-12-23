import { describe, expect, it } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';
import { deleteUse, realDate, saveColumns } from '../bridge/tools/sheetUses';

const COURSE = '0b7e9a52-0000-4000-8000-000000000001';
const A = '0b7e9a52-0000-4000-8000-00000000000a';
const B = '0b7e9a52-0000-4000-8000-00000000000b';
const item = (id: string, title: string): GradeItemRecord => ({ id, courseId: COURSE, updatedAt: `t-${id}`, title, type: 'project' }) as unknown as GradeItemRecord;

/** A fake connector context: *entries* and *stamps* are what the server answers on the re-read before a save. */
async function fakeCtx(opts: { entries?: string[]; stamps?: Record<string, string>; failDelete?: boolean | RegExp } = {}) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const master = await crypto.subtle.importKey('raw', new Uint8Array(32), 'HKDF', false, ['deriveKey', 'deriveBits']);
  const calls: string[] = [];
  const api = {
    get: async (path: string) => {
      if (path.startsWith('/gradebook/items')) return [A, B].map((id) => ({ id, course_id: COURSE, updated_at: opts.stamps?.[id] ?? `t-${id}` }));
      if (path.startsWith('/gradebook/entries')) return (opts.entries ?? []).map((itemId, n) => ({ id: `e${n}`, item_id: itemId, student_id: 's' }));
      return [];
    },
    put: async (path: string) => {
      calls.push(`put ${path}`);
      return {};
    },
    delete: async (path: string) => {
      if (opts.failDelete === true || (opts.failDelete && opts.failDelete.test(path))) throw new Error('409 has grades');
      calls.push(`delete ${path}`);
    },
  };
  const keys = { get: async () => ({ key, master, keyId: new Uint8Array(16), fallbackKeys: [] }) };
  return { ctx: { api, keys } as unknown as Parameters<typeof saveColumns>[0], calls };
}

describe('sheet use saves (#440)', () => {
  it('refuses the whole save when a grade arrived after the use was read', async () => {
    const { ctx, calls } = await fakeCtx({ entries: [B] });
    await expect(saveColumns(ctx, [item(A, 'A'), item(B, 'B')], [item(A, 'A2')], [], true)).rejects.toThrow(/already have grades/);
    expect(calls).toEqual([]);
  });

  it('ignores grades for settings-only saves but still refuses a column changed meanwhile', async () => {
    const { ctx, calls } = await fakeCtx({ entries: [A] });
    await saveColumns(ctx, [item(A, 'A')], [item(A, 'A2')], [], false);
    expect(calls).toEqual([`put /gradebook/items/${A}`]);
    const stale = await fakeCtx({ stamps: { [B]: 'newer' } });
    await expect(saveColumns(stale.ctx, [item(A, 'A'), item(B, 'B')], [item(A, 'A2')], [], false)).rejects.toThrow(/changed since it was read/);
    expect(stale.calls).toEqual([]);
  });

  it('names what was already done when a later step fails', async () => {
    const { ctx, calls } = await fakeCtx({ failDelete: true });
    await expect(saveColumns(ctx, [item(A, 'A'), item(B, 'B')], [item(A, 'A2')], [item(B, 'B')], true)).rejects.toThrow(/already done: saved "A2"/);
    expect(calls).toEqual([`put /gradebook/items/${A}`]);
  });

  it('closes the team sign-up link before a use goes, and keeps the use when that fails or a grade arrived', async () => {
    const use = [item(A, 'A'), item(B, 'B')].map((i) => ({ ...i, rubricGroup: 'g' }));
    const { ctx, calls } = await fakeCtx();
    await deleteUse(ctx, use);
    expect(calls[0]).toMatch(new RegExp(`^delete /courses/${COURSE}/sheet-shares/[0-9a-f]{64}/signup$`));
    expect(calls.slice(1)).toEqual([`delete /gradebook/items/${A}`, `delete /gradebook/items/${B}`]);
    const failing = await fakeCtx({ failDelete: /signup$/ });
    await expect(deleteUse(failing.ctx, use)).rejects.toThrow();
    const graded = await fakeCtx({ entries: [B] });
    await expect(deleteUse(graded.ctx, use)).rejects.toThrow(/already have grades/);
    expect([...failing.calls, ...graded.calls]).toEqual([]);
  });

  it('accepts only days that exist', () => {
    expect(realDate('2026-02-28')).toBe(true);
    expect(realDate('2026-02-30')).toBe(false);
    expect(realDate('2026-13-45')).toBe(false);
  });
});
