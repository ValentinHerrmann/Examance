import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARGON2_PARAMS, Argon2UnavailableError, argon2idHash, type Argon2id } from '#lib/crypto/argon2Core';
import { deriveArgon2Key, settleWorkerReply } from '#lib/crypto/keyDerivation';
import type { Argon2WorkerResponse } from '#lib/workers/argon2Worker';
// The real library: the bare `hash-wasm` specifier is aliased to the fast mock (vite.config.ts).
import { argon2id as realArgon2id } from 'hash-wasm-real';
import { setArgon2Available } from './mocks/argon2Mock';

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const real = realArgon2id as unknown as Argon2id;

// A stub worker that answers every request with `reply`.
let reply: Argon2WorkerResponse = { error: 'unset' };
vi.mock('#lib/workers/spawn', () => ({
  spawnArgon2Worker: () => {
    const worker: any = { terminate: vi.fn(), onmessage: null, onerror: null };
    worker.postMessage = () => queueMicrotask(() => worker.onmessage({ data: reply }));
    return worker;
  },
}));

describe('argon2idHash (shared by the worker and the main-thread fallback)', () => {
  it('pins the Argon2id parameters and passes password and salt through untouched', async () => {
    let seen: unknown;
    const lib: Argon2id = async (o) => ((seen = o), new Uint8Array([1, 2, 3]));
    const pass = new TextEncoder().encode('pw');
    const salt = new Uint8Array(16).fill(7);
    const out = await argon2idHash(pass, salt, lib);
    expect(Array.from(out)).toEqual([1, 2, 3]);
    expect(seen).toEqual({ password: pass, salt, iterations: 3, memorySize: 65536, parallelism: 4, hashLength: 32, outputType: 'binary' });
    expect(ARGON2_PARAMS).toEqual({ iterations: 3, memorySize: 65536, parallelism: 4, hashLength: 32 });
  });

  it('refuses an empty password before reaching the library', async () => {
    await expect(argon2idHash('', new Uint8Array(16), real)).rejects.toThrow(/empty password/);
  });

  // Vectors from argon2-cffi `hash_secret_raw` (Argon2id, t=3, m=65536, p=4, 32 bytes); they also matched the previous library, so every stored envelope still opens (docs/dev/fast_reopen.md).
  it.each([
    {
      pass: 'correct horse battery staple',
      salt: Uint8Array.from({ length: 16 }, (_, i) => i + 1),
      want: '6ec690471257037ee9c75b275e6161c1c2f4335ab541400534dba6769a444397',
    },
    {
      pass: 'pässwörd-ü',
      salt: new Uint8Array(16).fill(0xff),
      want: '69d161107a04f8648d4199c71dc8adfb115b2b1d6493b314db31b999dbd731b8',
    },
  ])('matches the known answer for $pass', async ({ pass, salt, want }) => {
    expect(hex(await argon2idHash(pass, salt, real))).toBe(want);
  }, 30_000);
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
    const compile: Argon2id = async () => Promise.reject(new WebAssembly.CompileError('refused'));
    await expect(argon2idHash('pw', new Uint8Array(16), compile)).rejects.toBeInstanceOf(Argon2UnavailableError);
    const failing: Argon2id = async () => Promise.reject(new Error('bad params'));
    const err = await argon2idHash('pw', new Uint8Array(16), failing).catch((e) => e);
    expect(err).not.toBeInstanceOf(Argon2UnavailableError);
  });
});
