import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARGON2_PARAMS, Argon2UnavailableError, argon2idHash } from '#lib/crypto/argon2Core';
import { deriveArgon2Key, settleWorkerReply } from '#lib/crypto/keyDerivation';
import type { Argon2WorkerResponse } from '#lib/workers/argon2Worker';
import { setArgon2Available } from './mocks/argon2Mock';

// A stub worker that answers every request with `reply`.
let reply: Argon2WorkerResponse = { error: 'unset' };
vi.mock('#lib/workers/spawn', () => ({
  spawnArgon2Worker: () => {
    const worker: any = { terminate: vi.fn(), onmessage: null, onerror: null };
    worker.postMessage = () => queueMicrotask(() => worker.onmessage({ data: reply }));
    return worker;
  },
}));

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

describe('deriveArgon2Key with a worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setArgon2Available(false);
  });

  it('a load failure in the worker falls back to the identical main-thread hash; a hash error stays final', async () => {
    vi.stubGlobal('Worker', class {});
    setArgon2Available(true);
    const salt = new Uint8Array(16).fill(5);
    reply = { unavailable: 'Argon2UnavailableError: no WASM' };
    const { rawKey } = await deriveArgon2Key('pw', salt);
    expect(rawKey).toEqual(await argon2idHash('pw', salt));

    reply = { error: 'out of memory' };
    await expect(deriveArgon2Key('pw', salt)).rejects.toBeInstanceOf(Argon2UnavailableError);
  });

  it('settles each reply kind', () => {
    expect(settleWorkerReply({ hash: new Uint8Array([9]) })).toEqual(new Uint8Array([9]));
    expect(() => settleWorkerReply({ error: 'boom' })).toThrow('boom');
    expect(() => settleWorkerReply({ unavailable: 'no lib' })).toThrow('no lib');
  });
});

describe('argon2idHash load failures', () => {
  it('reports a WASM compile failure as unavailable and passes a hash error through', async () => {
    const compile = { hash: async () => Promise.reject(new WebAssembly.CompileError('refused')) };
    await expect(argon2idHash('pw', new Uint8Array(16), compile)).rejects.toBeInstanceOf(Argon2UnavailableError);
    const failing = { hash: async () => Promise.reject(new Error('bad params')) };
    const err = await argon2idHash('pw', new Uint8Array(16), failing).catch((e) => e);
    expect(err).not.toBeInstanceOf(Argon2UnavailableError);
  });
});
