/** AES-256-GCM helpers. SECURITY INVARIANTS: every encrypt() draws a fresh random 12-byte IV via crypto.getRandomValues; IVs are never reused or taken from external input (the one exception, `encryptWithIv`, serves a key that encrypts once); decrypt needs the IV stored with the ciphertext; a tampered ciphertext makes decrypt() throw (GCM auth failure). */

export interface EncryptResult {
  /** AES-256-GCM ciphertext (includes 16-byte GCM authentication tag appended by Web Crypto). */
  ciphertext: Uint8Array;
  /** Fresh random 12-byte IV used for this encryption. Must be stored with ciphertext. */
  iv: Uint8Array;
}

/** Converts a Uint8Array view to an ArrayBuffer slice honouring byteOffset/byteLength, so WebCrypto never gets a whole WASM heap or shared buffer. */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function gcmParams(iv: ArrayBuffer, additionalData?: Uint8Array): AesGcmParams {
  return additionalData ? { name: 'AES-GCM', iv, additionalData: toArrayBuffer(additionalData) } : { name: 'AES-GCM', iv };
}

/** Encrypt with AES-256-GCM using a fresh random 12-byte IV per call; `additionalData` binds the ciphertext to its context. */
export async function encrypt(key: CryptoKey, plaintext: Uint8Array, additionalData?: Uint8Array): Promise<EncryptResult> {
  return encryptWithIv(key, plaintext, crypto.getRandomValues(new Uint8Array(12)), additionalData);
}

/** Only for a key that encrypts exactly once (the archive's per-file key, derived from the header nonce the format also uses as IV); every other caller takes `encrypt`. */
export async function encryptWithIv(key: CryptoKey, plaintext: Uint8Array, iv: Uint8Array, additionalData?: Uint8Array): Promise<EncryptResult> {
  const plaintextBuffer = toArrayBuffer(plaintext);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    gcmParams(toArrayBuffer(iv), additionalData),
    key,
    plaintextBuffer
  );

  return {
    ciphertext: new Uint8Array(ciphertextBuffer),
    iv,
  };
}

/** Decrypt AES-256-GCM, then retry under each `fallbackKeys` entry (the session's PBKDF2 and legacy keys, injected by the caller; never used to encrypt). @throws DOMException if the GCM tag fails (tampered data or wrong key/IV). */
export async function decrypt(
  key: CryptoKey | null | undefined,
  ciphertext: Uint8Array,
  iv: Uint8Array,
  fallbackKeys: readonly (CryptoKey | null | undefined)[] = [],
  additionalData?: Uint8Array
): Promise<Uint8Array> {
  const params = gcmParams(toArrayBuffer(iv), additionalData);
  const ciphertextBuffer = toArrayBuffer(ciphertext);

  let primaryErr: unknown = null;
  if (key) {
    try {
      const plaintextBuffer = await crypto.subtle.decrypt(
        params,
        key,
        ciphertextBuffer
      );
      return new Uint8Array(plaintextBuffer);
    } catch (err) {
      primaryErr = err;
    }
  }

  for (const candidate of fallbackKeys) {
    if (!candidate) continue;
    try {
      const plaintextBuffer = await crypto.subtle.decrypt(
        params,
        candidate,
        ciphertextBuffer
      );
      return new Uint8Array(plaintextBuffer);
    } catch {
      // Try the next candidate; the primary error is thrown if all fail.
    }
  }

  throw primaryErr || new Error('Decryption failed: no valid key provided');
}

/** Safe Uint8Array to Base64 string converter (chunks array to prevent call stack size exceeded). */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK_SIZE = 0x8000; // 32KB
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]); // NOSONAR: byte values only (0-255), and the hot path of multi-MB scans
  }
  return btoa(binary);
}

/** Strip trailing base64 `=` padding with a loop: the `/=+$/` regex backtracks quadratically on long `=` runs. */
export function stripBase64Padding(b64: string): string {
  let end = b64.length;
  while (end > 0 && b64[end - 1] === '=') end--;
  return b64.slice(0, end);
}

/** Encode Uint8Array to base64url string (for JSON serialization). */
export function toBase64url(bytes: Uint8Array): string {
  return stripBase64Padding(uint8ArrayToBase64(bytes).replaceAll('+', '-').replaceAll('/', '_'));
}

/** Decodes Base64/Base64URL (chunked, trims whitespace, restores padding, maps - and _) to a Uint8Array. */
export function base64ToUint8Array(b64: string): Uint8Array {
  if (!b64?.trim()) return new Uint8Array(0);

  let normalized = b64.trim().replaceAll('-', '+').replaceAll('_', '/');
  const pad = (4 - (normalized.length % 4)) % 4;
  if (pad < 4) {
    normalized += '='.repeat(pad);
  }

  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.codePointAt(i) ?? 0;
  }
  return bytes;
}
