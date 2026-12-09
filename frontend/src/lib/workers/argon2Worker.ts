import { Argon2UnavailableError, argon2idHash } from '#lib/crypto/argon2Core';

export interface Argon2WorkerRequest {
  pass: Uint8Array;
  salt: Uint8Array;
}

/** `unavailable`: Argon2 could not be loaded in the worker, so the caller hashes on the main thread; `error` is final. */
export type Argon2WorkerResponse = { hash: Uint8Array } | { unavailable: string } | { error: string };

self.onmessage = async (e: MessageEvent<Argon2WorkerRequest>) => {
  const { pass, salt } = e.data;
  try {
    const hash = await argon2idHash(pass, salt);
    (self as any).postMessage({ hash } satisfies Argon2WorkerResponse, [hash.buffer]);
  } catch (err) {
    const reply: Argon2WorkerResponse = err instanceof Argon2UnavailableError ? { unavailable: String(err) } : { error: String(err) };
    (self as any).postMessage(reply);
  } finally {
    pass.fill(0);
  }
};
