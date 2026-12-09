/** Argon2id hashing core (hash-wasm, its WASM inlined and compiled from our own bundle), shared by the worker (`workers/argon2Worker.ts`) and the main-thread fallback: one place for the parameters. */
import type { IArgon2Options } from 'hash-wasm';

/** Argon2 could not be loaded, and the caller cannot silently use something else. */
export class Argon2UnavailableError extends Error {
  constructor(cause?: unknown) {
    super(`Argon2 is not available in this browser right now: ${String(cause)}`);
    this.name = 'Argon2UnavailableError';
  }
}

/** Fixed for every wrap and legacy key: changing one value makes every stored envelope unopenable. */
export const ARGON2_PARAMS = { iterations: 3, memorySize: 65536 /* KiB = 64 MiB */, parallelism: 4, hashLength: 32 } as const;

export type Argon2id = (options: IArgon2Options & { outputType: 'binary' }) => Promise<Uint8Array>;

/** Loaded on first use, so pages that never derive a key never fetch it. */
export async function loadArgon2id(): Promise<Argon2id> {
  const { argon2id } = await import('hash-wasm');
  return argon2id;
}

/** The library or its WASM could not be loaded here (not a hash error): another context (the main thread) may still manage. */
export function isArgon2LoadFailure(err: unknown): boolean {
  if (err instanceof Argon2UnavailableError) return true;
  if (typeof WebAssembly === 'undefined') return true;
  return err instanceof WebAssembly.CompileError || err instanceof WebAssembly.LinkError;
}

/** Raw Argon2id bytes for the fixed key-derivation parameters; a load failure throws `Argon2UnavailableError`, a hash error anything else. `argon2id` is injectable for tests. */
export async function argon2idHash(pass: string | Uint8Array, salt: Uint8Array, argon2id?: Argon2id): Promise<Uint8Array> {
  const password = typeof pass === 'string' ? new TextEncoder().encode(pass) : pass;
  // hash-wasm refuses an empty password with an opaque message; no caller may wrap under one anyway.
  if (password.length === 0) throw new Error('Argon2 refuses an empty password.');
  let hash = argon2id;
  if (!hash) {
    try {
      hash = await loadArgon2id();
    } catch (err) {
      throw new Argon2UnavailableError(err);
    }
  }
  try {
    return await hash({ password, salt, ...ARGON2_PARAMS, outputType: 'binary' });
  } catch (err) {
    // hash-wasm compiles its WASM on the first hash, so a blocked compile surfaces here.
    throw isArgon2LoadFailure(err) && !(err instanceof Argon2UnavailableError) ? new Argon2UnavailableError(err) : err;
  }
}

/** Loads and compiles the WASM ahead of the first real hash (hash-wasm caches the compiled module): a tiny throwaway hash, no secret involved. */
export async function warmArgon2(): Promise<void> {
  const hash = await loadArgon2id();
  const dummy = new Uint8Array(8);
  await hash({ password: dummy, salt: dummy, iterations: 1, memorySize: 8, parallelism: 1, hashLength: 4, outputType: 'binary' });
}
