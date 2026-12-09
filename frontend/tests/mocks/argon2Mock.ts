/** Stand-in for `hash-wasm` in the node test environment (real Argon2id at 64 MiB per call would slow every crypto test). The switch lets a test put wrap and unwrap in different KDF states on purpose (that mismatch reached production when the mock always threw). The "available" implementation is a cheap deterministic stand-in, not Argon2; it only needs to differ from PBKDF2 for the same inputs. */
let available = false;

export function setArgon2Available(value: boolean): void {
  available = value;
}

export async function argon2id(options: { password: Uint8Array; salt: Uint8Array; hashLength: number }): Promise<Uint8Array> {
  if (!available) {
    throw new Error('Argon2 WASM not available in node test environment');
  }
  // Same digest as the earlier mock of `argon2-browser`, which saw the password as a string.
  const material = new TextEncoder().encode(`argon2-mock|${new TextDecoder().decode(options.password)}|`);
  const seed = new Uint8Array(material.length + options.salt.length);
  seed.set(material);
  seed.set(options.salt, material.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', seed));
  return digest.slice(0, options.hashLength);
}
