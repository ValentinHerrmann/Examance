import { describe, expect, it } from 'vitest';
import { ARGON2_PARAMS, argon2idHash } from '#lib/crypto/argon2Core';

// The bundled WASM build cannot run under node (it fetches its binary by URL), so the wiring is pinned here; the real output was checked against an argon2-cffi vector (docs/dev/session_key_wrap.md).
describe('argon2idHash (shared by the worker and the main-thread fallback)', () => {
  it('pins the Argon2id parameters and passes password and salt through untouched', async () => {
    let seen: any;
    const lib = { hash: async (o: any) => ((seen = o), { hash: new Uint8Array([1, 2, 3]) }) };
    const pass = new TextEncoder().encode('pw');
    const salt = new Uint8Array(16).fill(7);
    const out = await argon2idHash(pass, salt, lib);
    expect(Array.from(out)).toEqual([1, 2, 3]);
    expect(seen).toEqual({ pass, salt, type: 2, time: 3, mem: 65536, parallelism: 4, hashLen: 32 });
    expect(ARGON2_PARAMS).toEqual({ type: 2, time: 3, mem: 65536, parallelism: 4, hashLen: 32 });
  });
});
