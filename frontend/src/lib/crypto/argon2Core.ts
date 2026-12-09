/** Argon2id hashing core, shared by the worker (`workers/argon2Worker.ts`) and the main-thread fallback: one place for the parameters. */

export const ArgonType = {
  Argon2d: 0,
  Argon2i: 1,
  Argon2id: 2,
};

/** Argon2 could not be loaded, and the caller cannot silently use something else. */
export class Argon2UnavailableError extends Error {
  constructor(cause?: unknown) {
    super(`Argon2 is not available in this browser right now: ${String(cause)}`);
    this.name = 'Argon2UnavailableError';
  }
}

export const ARGON2_PARAMS = { type: ArgonType.Argon2id, time: 3, mem: 65536 /* 64 MB */, parallelism: 4, hashLen: 32 } as const;

export async function getArgon2(): Promise<any> {
  // Never a pre-existing global: any script on the page could have planted a fake `argon2` there.
  const planted = (globalThis as any).argon2;
  try {
    // @ts-expect-error — argon2-browser ships no types for the bundled build
    const argon2Module = await import('argon2-browser/dist/argon2-bundled.min.js');
    const mod: any = (argon2Module as any).default || argon2Module;
    if (mod && typeof mod.hash === 'function') {
      return mod;
    }
    // The UMD build may only register itself globally; accept that object, not one found before the import.
    const registered = (globalThis as any).argon2;
    if (registered && registered !== planted && typeof registered.hash === 'function') {
      return registered;
    }
  } catch {
    // Try main package export as secondary fallback
  }
  try {
    const argon2Module = await import('argon2-browser');
    const mod: any = (argon2Module as any).default || argon2Module;
    if (mod && typeof mod.hash === 'function') {
      return mod;
    }
  } catch {
    // Ignore resolution errors
  }
  throw new Error('Argon2 library could not be resolved');
}

/** The library or its WASM could not be loaded here (not a hash error): another context (the main thread) may still manage. */
export function isArgon2LoadFailure(err: unknown): boolean {
  if (err instanceof Argon2UnavailableError) return true;
  if (typeof WebAssembly === 'undefined') return true;
  return err instanceof WebAssembly.CompileError || err instanceof WebAssembly.LinkError;
}

/** Raw Argon2id bytes for the fixed key-derivation parameters; a load failure throws `Argon2UnavailableError`, a hash error anything else. `argon2` is injectable for tests. */
export async function argon2idHash(pass: string | Uint8Array, salt: Uint8Array, argon2?: any): Promise<Uint8Array> {
  let lib = argon2;
  if (!lib) {
    try {
      lib = await getArgon2();
    } catch (err) {
      throw new Argon2UnavailableError(err);
    }
  }
  try {
    const result = await lib.hash({ pass, salt, ...ARGON2_PARAMS });
    return new Uint8Array(result.hash);
  } catch (err) {
    // The bundled build compiles its WASM on the first hash, so a blocked compile surfaces here.
    throw isArgon2LoadFailure(err) && !(err instanceof Argon2UnavailableError) ? new Argon2UnavailableError(err) : err;
  }
}
