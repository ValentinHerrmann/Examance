import { Argon2UnavailableError, argon2idHash, warmArgon2 } from '#lib/crypto/argon2Core';

export interface Argon2WorkerRequest {
  pass: Uint8Array;
  salt: Uint8Array;
}

/** `unavailable`: Argon2 could not be loaded in the worker, so the caller hashes on the main thread; `error` is final. */
export type Argon2WorkerResponse = { hash: Uint8Array } | { unavailable: string } | { error: string };

// Compiled as soon as the worker starts, so a pre-started worker (`prewarmArgon2`) hashes without the load; a failure here resurfaces at the real hash.
const warm = warmArgon2().catch(() => {});

self.onmessage = async (e: MessageEvent<Argon2WorkerRequest>) => {
  const { pass, salt } = e.data;
  try {
    await warm;
    const hash = await argon2idHash(pass, salt);
    self.postMessage({ hash } satisfies Argon2WorkerResponse, { transfer: [hash.buffer as ArrayBuffer] });
  } catch (err) {
    const reply: Argon2WorkerResponse = err instanceof Argon2UnavailableError ? { unavailable: String(err) } : { error: String(err) };
    self.postMessage(reply);
  } finally {
    pass.fill(0);
  }
};
