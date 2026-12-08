import { argon2idHash } from '#lib/crypto/argon2Core';

export interface Argon2WorkerRequest {
  pass: Uint8Array;
  salt: Uint8Array;
}

export type Argon2WorkerResponse = { hash: Uint8Array } | { error: string };

self.onmessage = async (e: MessageEvent<Argon2WorkerRequest>) => {
  const { pass, salt } = e.data;
  try {
    const hash = await argon2idHash(pass, salt);
    (self as any).postMessage({ hash } satisfies Argon2WorkerResponse, [hash.buffer]);
  } catch (err) {
    (self as any).postMessage({ error: String(err) } satisfies Argon2WorkerResponse);
  } finally {
    pass.fill(0);
  }
};
