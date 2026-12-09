import { argon2idHash, warmArgon2 } from '#lib/crypto/argon2Core';

export interface Argon2WorkerRequest {
  pass: Uint8Array;
  salt: Uint8Array;
}

export type Argon2WorkerResponse = { hash: Uint8Array } | { error: string };

// Compiled as soon as the worker starts, so a pre-started worker (`prewarmArgon2`) hashes without the load; a failure here resurfaces at the real hash.
const warm = warmArgon2().catch(() => {});

self.onmessage = async (e: MessageEvent<Argon2WorkerRequest>) => {
  const { pass, salt } = e.data;
  try {
    await warm;
    const hash = await argon2idHash(pass, salt);
    (self as any).postMessage({ hash } satisfies Argon2WorkerResponse, [hash.buffer]);
  } catch (err) {
    (self as any).postMessage({ error: String(err) } satisfies Argon2WorkerResponse);
  } finally {
    pass.fill(0);
  }
};
